import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import * as fs from "fs/promises";
import * as path from "path";
import { PrismaService } from "../prisma/prisma.service";
import { SendMessageDto } from "./dto/send-message.dto";

export const CHAT_SEEN_TTL_SECONDS = 3600; // 1 hour after receiver sees message
export const CHAT_SEEN_TTL_MS = CHAT_SEEN_TTL_SECONDS * 1000;
export const CHAT_MAX_RETENTION_DAYS = 60; // Hard 60-day maximum retention for all messages (seen or unseen)
export const CHAT_MAX_RETENTION_SECONDS = CHAT_MAX_RETENTION_DAYS * 24 * 60 * 60;
export const CHAT_MAX_RETENTION_MS = CHAT_MAX_RETENTION_SECONDS * 1000;

// Backward-compatible exports
export const CHAT_MESSAGE_TTL_SECONDS = CHAT_SEEN_TTL_SECONDS;
export const CHAT_MESSAGE_TTL_MS = CHAT_SEEN_TTL_MS;

const EXPIRED_SWEEP_INTERVAL_MS = 5 * 60 * 1000; // Sweep every 5 minutes
const CHAT_MEDIA_PREFIXES = ["[IMAGE]", "[VIDEO]", "[PDF]"] as const;
const PROTECTED_KYC_PREFIX_REGEX = /^(?:idproof|id_proof|doc_|verification_|kyc_|proof_)/i;
const SAFE_UPLOAD_FILENAME_REGEX = /^[a-zA-Z0-9._-]+$/;

@Injectable()
export class ChatService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatService.name);
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === "test") {
      return;
    }
    this.ensureReadAtColumn()
      .then(() => this.purgeExpiredMessages())
      .catch((err) => {
        this.logger.warn(`Initial expired chat purge failed: ${err?.message || err}`);
      });
    this.cleanupTimer = setInterval(() => {
      this.purgeExpiredMessages().catch((err) => {
        this.logger.warn(`Scheduled expired chat purge failed: ${err?.message || err}`);
      });
    }, EXPIRED_SWEEP_INTERVAL_MS);
    if (typeof this.cleanupTimer.unref === "function") {
      this.cleanupTimer.unref();
    }
  }

  onModuleDestroy() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  /**
   * Non-destructive startup guard: ensures `chat_messages.read_at` exists
   * on production MySQL/MariaDB even if backend restarts before deploy.sh runs.
   */
  private async ensureReadAtColumn(): Promise<void> {
    if (
      typeof (this.prisma as any)?.$queryRawUnsafe !== "function" ||
      typeof (this.prisma as any)?.$executeRawUnsafe !== "function"
    ) {
      return;
    }
    try {
      const rows: any[] = await (this.prisma as any).$queryRawUnsafe(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chat_messages' AND COLUMN_NAME = 'read_at'`,
      );
      if (!Array.isArray(rows) || rows.length === 0) {
        await (this.prisma as any).$executeRawUnsafe(
          `ALTER TABLE \`chat_messages\` ADD COLUMN \`read_at\` datetime(3) DEFAULT NULL`,
        );
        this.logger.log("Added missing chat_messages.read_at column safely.");
      }
    } catch (err: any) {
      this.logger.warn(`chat_messages.read_at schema check skipped: ${err?.message || err}`);
    }
  }

  private getSeenExpirationCutoff(now: Date = new Date()): Date {
    return new Date(now.getTime() - CHAT_SEEN_TTL_MS);
  }

  private getMaxRetentionCutoff(now: Date = new Date()): Date {
    return new Date(now.getTime() - CHAT_MAX_RETENTION_MS);
  }

  private buildExpiredMessagesWhere(now: Date, conversationIds?: string[]) {
    const seenCutoff = this.getSeenExpirationCutoff(now);
    const maxCutoff = this.getMaxRetentionCutoff(now);
    const hasFilter = Array.isArray(conversationIds) && conversationIds.length > 0;

    return {
      ...(hasFilter ? { conversationId: { in: conversationIds } } : {}),
      OR: [
        // Rule 1: Delete all messages (seen or unseen) older than 60 days
        { createdAt: { lt: maxCutoff } },
        // Rule 2: Delete seen messages 1 hour after receiver viewed them
        { isRead: true, readAt: { lt: seenCutoff } },
        // Legacy fallback: pre-upgrade messages marked isRead=true without readAt
        { isRead: true, readAt: null, createdAt: { lt: seenCutoff } },
      ],
    };
  }

  private buildActiveMessagesWhere(now: Date, conversationId: string) {
    const seenCutoff = this.getSeenExpirationCutoff(now);
    const maxCutoff = this.getMaxRetentionCutoff(now);

    return {
      conversationId,
      createdAt: { gte: maxCutoff },
      OR: [
        { isRead: false },
        { isRead: true, readAt: { gte: seenCutoff } },
        { isRead: true, readAt: null, createdAt: { gte: seenCutoff } },
      ],
    };
  }

  private parseValidDate(raw: any): Date | null {
    if (raw == null) return null;
    const d = raw instanceof Date ? raw : new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  private serializeMessage(msg: any, fallbackNow: Date = new Date()) {
    const safeCreatedAt = this.parseValidDate(msg?.createdAt) ?? fallbackNow;
    const isRead = msg?.isRead === true || msg?.isRead === 1;
    const safeReadAt = isRead ? this.parseValidDate(msg?.readAt) : null;
    const maxExpiresAt = new Date(safeCreatedAt.getTime() + CHAT_MAX_RETENTION_MS);

    let expiresAtDate: Date;
    if (isRead && safeReadAt) {
      const seenExpiresAt = new Date(safeReadAt.getTime() + CHAT_SEEN_TTL_MS);
      expiresAtDate =
        seenExpiresAt.getTime() < maxExpiresAt.getTime()
          ? seenExpiresAt
          : maxExpiresAt;
    } else if (isRead) {
      // Legacy pre-upgrade read row fallback
      expiresAtDate = new Date(safeCreatedAt.getTime() + CHAT_SEEN_TTL_MS);
    } else {
      // Unseen message is NEVER deleted after 1 hour; capped only by 60-day max retention
      expiresAtDate = maxExpiresAt;
    }

    return {
      ...msg,
      isRead,
      readAt: safeReadAt ? safeReadAt.toISOString() : null,
      createdAt: safeCreatedAt.toISOString(),
      expiresAt: expiresAtDate.toISOString(),
      ttlSeconds: CHAT_SEEN_TTL_SECONDS,
      maxRetentionDays: CHAT_MAX_RETENTION_DAYS,
      maxRetentionSeconds: CHAT_MAX_RETENTION_SECONDS,
    };
  }

  /**
   * Extracts safe local `/uploads/<filename>` names from encoded chat media contents
   * (`[IMAGE]url|name`, `[VIDEO]url|name`, `[PDF]url|name`).
   */
  extractChatMediaFilenames(contents: Array<string | null | undefined>): string[] {
    const filenames = new Set<string>();

    for (const raw of contents) {
      if (typeof raw !== "string") continue;
      const trimmed = raw.trim();
      const matchedPrefix = CHAT_MEDIA_PREFIXES.find((p) => trimmed.startsWith(p));
      if (!matchedPrefix) continue;

      const body = trimmed.slice(matchedPrefix.length);
      const sepIdx = body.indexOf("|");
      const rawUrl = (sepIdx >= 0 ? body.slice(0, sepIdx) : body).trim();
      if (!rawUrl) continue;

      let urlPath = rawUrl;
      if (/^https?:\/\//i.test(rawUrl)) {
        try {
          urlPath = new URL(rawUrl).pathname;
        } catch {
          continue;
        }
      }

      const uploadMatch = urlPath.match(/^\/(?:api\/v1\/)?uploads\/([^/?#]+)$/i);
      if (!uploadMatch) continue;

      const filename = path.basename(uploadMatch[1]);
      if (
        !filename ||
        filename.includes("..") ||
        !SAFE_UPLOAD_FILENAME_REGEX.test(filename) ||
        PROTECTED_KYC_PREFIX_REGEX.test(filename)
      ) {
        continue;
      }

      filenames.add(filename);
    }

    return Array.from(filenames);
  }

  /**
   * Deletes uploaded chat media files from disk ONLY if no remaining chat message
   * or matrimonial profile references them.
   */
  async cleanupUnreferencedMediaFiles(filenames: string[]): Promise<number> {
    if (!filenames.length) return 0;

    const uploadDirs = Array.from(
      new Set(
        [
          process.env.CHAT_UPLOADS_DIR,
          path.join(process.cwd(), "uploads"),
        ].filter((d): d is string => Boolean(d && d.trim())),
      ),
    );

    let removedCount = 0;

    for (const filename of filenames) {
      if (
        !filename ||
        filename.includes("..") ||
        !SAFE_UPLOAD_FILENAME_REGEX.test(filename) ||
        PROTECTED_KYC_PREFIX_REGEX.test(filename)
      ) {
        continue;
      }

      try {
        // Verify no remaining chat message still references this file
        if (typeof (this.prisma.chatMessage as any)?.findFirst === "function") {
          const stillInChat = await this.prisma.chatMessage.findFirst({
            where: { content: { contains: filename } },
            select: { id: true },
          });
          if (stillInChat) {
            continue;
          }
        }

        // Verify no user profile references this file
        if (typeof (this.prisma.matrimonialProfile as any)?.findFirst === "function") {
          const stillInProfile = await this.prisma.matrimonialProfile.findFirst({
            where: {
              OR: [
                { photoUrl: { contains: filename } },
                { photos: { contains: filename } },
              ],
            },
            select: { id: true },
          });
          if (stillInProfile) {
            continue;
          }
        }

        for (const dir of uploadDirs) {
          const fullPath = path.join(dir, filename);
          try {
            await fs.unlink(fullPath);
            removedCount += 1;
            break;
          } catch (err: any) {
            if (err?.code !== "ENOENT") {
              this.logger.warn(
                `Could not delete expired chat media ${filename}: ${err?.message || err}`,
              );
            }
          }
        }
      } catch (err: any) {
        this.logger.warn(
          `Chat media cleanup check skipped for ${filename}: ${err?.message || err}`,
        );
      }
    }

    return removedCount;
  }

  private async syncConversationPreviews(
    conversationIds: string[],
    now: Date,
  ): Promise<Map<string, { lastMessage: string | null; lastMessageAt: Date | null }>> {
    const synced = new Map<
      string,
      { lastMessage: string | null; lastMessageAt: Date | null }
    >();
    const uniqueIds = Array.from(new Set(conversationIds.filter(Boolean)));

    for (const convId of uniqueIds) {
      const latestActive = await this.prisma.chatMessage.findFirst({
        where: this.buildActiveMessagesWhere(now, convId),
        orderBy: { createdAt: "desc" },
      });

      const lastMessage = latestActive?.content ?? null;
      const lastMessageAt = latestActive?.createdAt
        ? this.parseValidDate(latestActive.createdAt)
        : null;

      synced.set(convId, { lastMessage, lastMessageAt });

      if (typeof (this.prisma.chatConversation as any)?.update === "function") {
        try {
          await this.prisma.chatConversation.update({
            where: { id: convId },
            data: { lastMessage, lastMessageAt },
          });
        } catch (err: any) {
          this.logger.warn(
            `Failed to sync conversation preview for ${convId}: ${err?.message || err}`,
          );
        }
      }
    }

    return synced;
  }

  /**
   * Purges:
   * 1) Seen messages whose `readAt` is older than 1 hour (deletes for both users)
   * 2) All messages (seen or unseen) older than 60 days
   * Cleans up unreferenced attached media files and syncs conversation previews
   * while keeping conversation threads open.
   */
  async purgeExpiredMessages(
    conversationIds?: string[],
    now: Date = new Date(),
  ): Promise<{
    deletedCount: number;
    syncedPreviews: Map<
      string,
      { lastMessage: string | null; lastMessageAt: Date | null }
    >;
  }> {
    const where = this.buildExpiredMessagesWhere(now, conversationIds);
    const expiredMessages = await this.prisma.chatMessage.findMany({
      where,
      select: {
        id: true,
        conversationId: true,
        content: true,
      },
    });

    if (!Array.isArray(expiredMessages) || expiredMessages.length === 0) {
      return { deletedCount: 0, syncedPreviews: new Map() };
    }

    const expiredIds = expiredMessages.map((m: any) => m.id).filter(Boolean);
    const affectedConvIds = Array.from(
      new Set(expiredMessages.map((m: any) => m.conversationId).filter(Boolean)),
    );
    const mediaFilenames = this.extractChatMediaFilenames(
      expiredMessages.map((m: any) => m.content),
    );

    const deleted = await this.prisma.chatMessage.deleteMany({
      where: { id: { in: expiredIds } },
    });

    const syncedPreviews = await this.syncConversationPreviews(affectedConvIds, now);

    if (mediaFilenames.length > 0) {
      await this.cleanupUnreferencedMediaFiles(mediaFilenames);
    }

    return {
      deletedCount: deleted?.count ?? expiredIds.length,
      syncedPreviews,
    };
  }

  private async getMyProfile(userId: string) {
    const profile = await this.prisma.matrimonialProfile.findUnique({
      where: { userId },
    });
    if (!profile) {
      throw new BadRequestException("You must have an active candidate profile to use chat");
    }
    return profile;
  }

  async getUserConversations(userId: string) {
    const myProfile = await this.getMyProfile(userId);
    const myProfileId = myProfile.id;

    const conversations = await this.prisma.chatConversation.findMany({
      where: {
        OR: [
          { participant1Id: myProfileId },
          { participant2Id: myProfileId },
        ],
      },
      orderBy: { updatedAt: "desc" },
    });

    const now = new Date();
    const maxCutoff = this.getMaxRetentionCutoff(now);

    // Enforce seen+1h and 60-day retention rules before listing (never deletes unread < 60d!)
    const convIds = conversations.map((c) => c.id);
    const purgeResult =
      convIds.length > 0
        ? await this.purgeExpiredMessages(convIds, now)
        : { deletedCount: 0, syncedPreviews: new Map() };

    // Single batched query for all active accepted connections of this user
    const activeConnections = await this.prisma.matchInterest.findMany({
      where: {
        status: "ACCEPTED",
        OR: [
          { senderProfileId: myProfileId },
          { receiverProfileId: myProfileId },
        ],
      },
      select: {
        id: true,
        senderProfileId: true,
        receiverProfileId: true,
      },
    });
    const activeConnectionByPartner = new Map<string, string>();
    for (const conn of activeConnections) {
      const pid =
        conn.senderProfileId === myProfileId
          ? conn.receiverProfileId
          : conn.senderProfileId;
      activeConnectionByPartner.set(pid, conn.id);
    }

    const results = await Promise.all(
      conversations.map(async (conv) => {
        const partnerProfileId =
          conv.participant1Id === myProfileId
            ? conv.participant2Id
            : conv.participant1Id;

        const partnerProfile = await this.prisma.matrimonialProfile.findUnique({
          where: { id: partnerProfileId },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            photoUrl: true,
            photos: true,
            gender: true,
            maritalStatus: true,
            city: true,
            district: { select: { name: true, gujaratiName: true } },
            state: true,
            occupation: true,
            designation: true,
          },
        });

        // Unread messages remain alive up to the 60-day cap (NOT deleted after 1 hour!)
        const unreadCount = await this.prisma.chatMessage.count({
          where: {
            conversationId: conv.id,
            receiverId: myProfileId,
            isRead: false,
            createdAt: { gte: maxCutoff },
          },
        });

        const activeInterestId = activeConnectionByPartner.get(partnerProfileId) ?? null;

        const synced = purgeResult.syncedPreviews.get(conv.id);
        const effectiveLastMessage = synced ? synced.lastMessage : conv.lastMessage;
        const effectiveLastMessageAt = synced
          ? synced.lastMessageAt
          : this.parseValidDate(conv.lastMessageAt);

        const hasValidLastMsg = Boolean(
          effectiveLastMessage &&
            effectiveLastMessageAt &&
            effectiveLastMessageAt.getTime() >= maxCutoff.getTime(),
        );

        return {
          id: conv.id,
          partnerProfileId,
          partnerProfile,
          lastMessage: hasValidLastMsg ? effectiveLastMessage : null,
          lastMessageAt:
            hasValidLastMsg && effectiveLastMessageAt
              ? effectiveLastMessageAt.toISOString()
              : null,
          unreadCount,
          isConnectionActive: Boolean(activeInterestId),
          interestId: activeInterestId,
          serverTime: now.toISOString(),
          disappearingMessagesSeconds: CHAT_SEEN_TTL_SECONDS,
          maxRetentionDays: CHAT_MAX_RETENTION_DAYS,
          createdAt:
            conv.createdAt instanceof Date
              ? conv.createdAt.toISOString()
              : conv.createdAt,
        };
      }),
    );

    return results;
  }

  async getConversationMessages(userId: string, conversationId: string) {
    const myProfile = await this.getMyProfile(userId);
    const myProfileId = myProfile.id;

    const conv = await this.prisma.chatConversation.findUnique({
      where: { id: conversationId },
    });

    if (!conv) {
      throw new NotFoundException("Conversation not found");
    }

    if (
      conv.participant1Id !== myProfileId &&
      conv.participant2Id !== myProfileId
    ) {
      throw new ForbiddenException("You do not have access to this conversation");
    }

    const now = new Date();
    const maxCutoff = this.getMaxRetentionCutoff(now);

    // Purge expired messages (seen > 1h OR created > 60d) before marking newly viewed messages
    await this.purgeExpiredMessages([conversationId], now);

    // Mark ONLY unseen incoming messages for this receiver as read and stamp `readAt = now`.
    // Existing readAt values are never overwritten, so reopening chat never resets the 1-hour timer.
    await this.prisma.chatMessage.updateMany({
      where: {
        conversationId,
        receiverId: myProfileId,
        isRead: false,
        createdAt: { gte: maxCutoff },
      },
      data: { isRead: true, readAt: now },
    });

    const messages = await this.prisma.chatMessage.findMany({
      where: this.buildActiveMessagesWhere(now, conversationId),
      orderBy: { createdAt: "asc" },
      take: 200,
    });

    const partnerProfileId =
      conv.participant1Id === myProfileId
        ? conv.participant2Id
        : conv.participant1Id;

    const partnerProfile = await this.prisma.matrimonialProfile.findUnique({
      where: { id: partnerProfileId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        photoUrl: true,
        gender: true,
        maritalStatus: true,
        city: true,
        district: { select: { name: true, gujaratiName: true } },
        designation: true,
        occupation: true,
      },
    });

    // Check if mutual connection is still accepted and active
    const activeConnection = await this.prisma.matchInterest.findFirst({
      where: {
        OR: [
          { senderProfileId: myProfileId, receiverProfileId: partnerProfileId },
          { senderProfileId: partnerProfileId, receiverProfileId: myProfileId },
        ],
        status: "ACCEPTED",
      },
    });

    return {
      conversationId: conv.id,
      myProfileId,
      partnerProfile,
      interestId: activeConnection ? activeConnection.id : null,
      isConnectionActive: Boolean(activeConnection),
      serverTime: now.toISOString(),
      disappearingMessagesSeconds: CHAT_SEEN_TTL_SECONDS,
      maxRetentionDays: CHAT_MAX_RETENTION_DAYS,
      maxRetentionSeconds: CHAT_MAX_RETENTION_SECONDS,
      messages: messages.map((m) => this.serializeMessage(m, now)),
    };
  }

  async getOrCreateConversationWithPartner(userId: string, partnerProfileId: string) {
    const myProfile = await this.getMyProfile(userId);
    const myProfileId = myProfile.id;

    if (myProfileId === partnerProfileId) {
      throw new BadRequestException("You cannot start a chat with yourself");
    }

    // Check if connection is accepted
    const connection = await this.prisma.matchInterest.findFirst({
      where: {
        OR: [
          { senderProfileId: myProfileId, receiverProfileId: partnerProfileId },
          { senderProfileId: partnerProfileId, receiverProfileId: myProfileId },
        ],
        status: "ACCEPTED",
      },
    });

    if (!connection) {
      throw new ForbiddenException(
        "You can only chat after a connection request is accepted",
      );
    }

    const p1 = myProfileId < partnerProfileId ? myProfileId : partnerProfileId;
    const p2 = myProfileId < partnerProfileId ? partnerProfileId : myProfileId;

    let conv = await this.prisma.chatConversation.findUnique({
      where: {
        participant1Id_participant2Id: {
          participant1Id: p1,
          participant2Id: p2,
        },
      },
    });

    if (!conv) {
      conv = await this.prisma.chatConversation.create({
        data: {
          participant1Id: p1,
          participant2Id: p2,
        },
      });
    }

    return this.getConversationMessages(userId, conv.id);
  }

  async sendMessage(userId: string, dto: SendMessageDto) {
    const myProfile = await this.getMyProfile(userId);
    const myProfileId = myProfile.id;

    let conversationId = dto.conversationId;
    let targetReceiverId = dto.receiverProfileId;

    if (conversationId) {
      const conv = await this.prisma.chatConversation.findUnique({
        where: { id: conversationId },
      });
      if (!conv) {
        throw new NotFoundException("Conversation not found");
      }
      if (conv.participant1Id !== myProfileId && conv.participant2Id !== myProfileId) {
        throw new ForbiddenException("Not authorized in this conversation");
      }
      targetReceiverId =
        conv.participant1Id === myProfileId
          ? conv.participant2Id
          : conv.participant1Id;
    } else if (targetReceiverId) {
      // Find or create conversation
      const p1 = myProfileId < targetReceiverId ? myProfileId : targetReceiverId;
      const p2 = myProfileId < targetReceiverId ? targetReceiverId : myProfileId;

      let conv = await this.prisma.chatConversation.findUnique({
        where: {
          participant1Id_participant2Id: {
            participant1Id: p1,
            participant2Id: p2,
          },
        },
      });

      if (!conv) {
        // Verify accepted connection exists
        const connection = await this.prisma.matchInterest.findFirst({
          where: {
            OR: [
              { senderProfileId: myProfileId, receiverProfileId: targetReceiverId },
              { senderProfileId: targetReceiverId, receiverProfileId: myProfileId },
            ],
            status: "ACCEPTED",
          },
        });
        if (!connection) {
          throw new ForbiddenException("You can only chat after connection request is accepted");
        }

        conv = await this.prisma.chatConversation.create({
          data: {
            participant1Id: p1,
            participant2Id: p2,
          },
        });
      }
      conversationId = conv.id;
    } else {
      throw new BadRequestException("Either conversationId or receiverProfileId must be provided");
    }

    // Enforce active connection check: Messaging stops immediately if connection is refused/disconnected
    const activeConnection = await this.prisma.matchInterest.findFirst({
      where: {
        OR: [
          { senderProfileId: myProfileId, receiverProfileId: targetReceiverId! },
          { senderProfileId: targetReceiverId!, receiverProfileId: myProfileId },
        ],
        status: "ACCEPTED",
      },
    });

    if (!activeConnection) {
      throw new ForbiddenException(
        "આ સભ્ય સાથેનો સંબંધ રદ થયેલ છે, જેથી વાતચીત બંધ કરવામાં આવી છે (Connection has been refused/disconnected. Messaging has been stopped.)",
      );
    }

    const now = new Date();

    // Clean any expired (seen > 1h or created > 60d) messages before appending
    await this.purgeExpiredMessages([conversationId], now);

    const trimmedContent = dto.content.trim();

    const message = await this.prisma.chatMessage.create({
      data: {
        conversationId,
        senderId: myProfileId,
        receiverId: targetReceiverId!,
        content: trimmedContent,
        isRead: false,
        readAt: null,
        createdAt: now,
      },
    });

    await this.prisma.chatConversation.update({
      where: { id: conversationId },
      data: {
        lastMessage: trimmedContent,
        lastMessageAt: now,
      },
    });

    return {
      ...this.serializeMessage(message, now),
      serverTime: now.toISOString(),
    };
  }

  async markAsRead(userId: string, conversationId: string) {
    const myProfile = await this.getMyProfile(userId);
    const now = new Date();
    const maxCutoff = this.getMaxRetentionCutoff(now);

    await this.purgeExpiredMessages([conversationId], now);

    return this.prisma.chatMessage.updateMany({
      where: {
        conversationId,
        receiverId: myProfile.id,
        isRead: false,
        createdAt: { gte: maxCutoff },
      },
      data: { isRead: true, readAt: now },
    });
  }

  async deleteConversation(userId: string, conversationId: string) {
    const myProfile = await this.getMyProfile(userId);
    const conv = await this.prisma.chatConversation.findUnique({
      where: { id: conversationId },
    });

    if (!conv) {
      throw new NotFoundException("Conversation not found");
    }

    if (
      conv.participant1Id !== myProfile.id &&
      conv.participant2Id !== myProfile.id
    ) {
      throw new ForbiddenException("You do not have access to delete this conversation");
    }

    const existingMessages = await this.prisma.chatMessage.findMany({
      where: { conversationId },
      select: { content: true },
    });
    const mediaFilenames = this.extractChatMediaFilenames(
      (existingMessages || []).map((m: any) => m.content),
    );

    // Delete messages first to be clean across all DB configurations
    await this.prisma.chatMessage.deleteMany({
      where: { conversationId },
    });

    await this.prisma.chatConversation.delete({
      where: { id: conversationId },
    });

    if (mediaFilenames.length > 0) {
      await this.cleanupUnreferencedMediaFiles(mediaFilenames);
    }

    this.logger.log(`Deleted conversation ${conversationId} by user ${userId} (profile: ${myProfile.id})`);

    return {
      success: true,
      message: "Conversation deleted successfully",
    };
  }

  async clearMessages(userId: string, conversationId: string) {
    const myProfile = await this.getMyProfile(userId);
    const conv = await this.prisma.chatConversation.findUnique({
      where: { id: conversationId },
    });

    if (!conv) {
      throw new NotFoundException("Conversation not found");
    }

    if (
      conv.participant1Id !== myProfile.id &&
      conv.participant2Id !== myProfile.id
    ) {
      throw new ForbiddenException("You do not have access to clear this conversation");
    }

    const existingMessages = await this.prisma.chatMessage.findMany({
      where: { conversationId },
      select: { content: true },
    });
    const mediaFilenames = this.extractChatMediaFilenames(
      (existingMessages || []).map((m: any) => m.content),
    );

    await this.prisma.chatMessage.deleteMany({
      where: { conversationId },
    });

    await this.prisma.chatConversation.update({
      where: { id: conversationId },
      data: {
        lastMessage: null,
        lastMessageAt: null,
      },
    });

    if (mediaFilenames.length > 0) {
      await this.cleanupUnreferencedMediaFiles(mediaFilenames);
    }

    this.logger.log(`Cleared all messages in conversation ${conversationId} by user ${userId}`);

    return {
      success: true,
      message: "All messages cleared successfully",
    };
  }

  async deleteMessage(userId: string, messageId: string) {
    const myProfile = await this.getMyProfile(userId);
    const message = await this.prisma.chatMessage.findUnique({
      where: { id: messageId },
      include: { conversation: true },
    });

    if (!message) {
      throw new NotFoundException("Message not found");
    }

    // Sender or participant can delete
    if (
      message.senderId !== myProfile.id &&
      message.conversation.participant1Id !== myProfile.id &&
      message.conversation.participant2Id !== myProfile.id
    ) {
      throw new ForbiddenException("You do not have permission to delete this message");
    }

    const conversationId = message.conversationId;
    const mediaFilenames = this.extractChatMediaFilenames([message.content]);

    await this.prisma.chatMessage.delete({
      where: { id: messageId },
    });

    // Update conversation's lastMessage to the latest remaining active message
    const now = new Date();
    const lastRemaining = await this.prisma.chatMessage.findFirst({
      where: this.buildActiveMessagesWhere(now, conversationId),
      orderBy: { createdAt: "desc" },
    });

    await this.prisma.chatConversation.update({
      where: { id: conversationId },
      data: {
        lastMessage: lastRemaining?.content || null,
        lastMessageAt: lastRemaining?.createdAt || null,
      },
    });

    if (mediaFilenames.length > 0) {
      await this.cleanupUnreferencedMediaFiles(mediaFilenames);
    }

    this.logger.log(`Deleted message ${messageId} in conversation ${conversationId} by user ${userId}`);

    return {
      success: true,
      message: "Message deleted successfully",
    };
  }
}
