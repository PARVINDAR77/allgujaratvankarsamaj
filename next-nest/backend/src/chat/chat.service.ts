import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { SendMessageDto } from "./dto/send-message.dto";

export const CHAT_MESSAGE_TTL_SECONDS = 3600; // 1 hour
export const CHAT_MESSAGE_TTL_MS = CHAT_MESSAGE_TTL_SECONDS * 1000;
const EXPIRED_SWEEP_INTERVAL_MS = 5 * 60 * 1000; // Sweep every 5 minutes

@Injectable()
export class ChatService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatService.name);
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === "test") {
      return;
    }
    this.purgeExpiredMessages().catch((err) => {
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

  private getExpirationCutoff(now: Date = new Date()): Date {
    return new Date(now.getTime() - CHAT_MESSAGE_TTL_MS);
  }

  private serializeMessage(msg: any, fallbackNow: Date = new Date()) {
    const rawCreatedAt = msg?.createdAt ?? fallbackNow;
    const createdAtDate =
      rawCreatedAt instanceof Date ? rawCreatedAt : new Date(rawCreatedAt);
    const safeCreatedAt = Number.isNaN(createdAtDate.getTime())
      ? fallbackNow
      : createdAtDate;
    const expiresAtDate = new Date(safeCreatedAt.getTime() + CHAT_MESSAGE_TTL_MS);

    return {
      ...msg,
      createdAt: safeCreatedAt.toISOString(),
      expiresAt: expiresAtDate.toISOString(),
      ttlSeconds: CHAT_MESSAGE_TTL_SECONDS,
    };
  }

  async purgeExpiredMessages(conversationIds?: string[]): Promise<number> {
    const cutoff = this.getExpirationCutoff();
    const hasFilter = Array.isArray(conversationIds) && conversationIds.length > 0;

    const deleted = await this.prisma.chatMessage.deleteMany({
      where: {
        ...(hasFilter ? { conversationId: { in: conversationIds } } : {}),
        createdAt: { lt: cutoff },
      },
    });

    if (typeof (this.prisma.chatConversation as any)?.updateMany === "function") {
      await this.prisma.chatConversation.updateMany({
        where: {
          ...(hasFilter ? { id: { in: conversationIds } } : {}),
          lastMessageAt: { lt: cutoff },
        },
        data: {
          lastMessage: null,
          lastMessageAt: null,
        },
      });
    }

    return deleted?.count ?? 0;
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

    // Enforce 1-hour auto-disappearing TTL across user's conversations before listing
    const convIds = conversations.map((c) => c.id);
    if (convIds.length > 0) {
      await this.purgeExpiredMessages(convIds);
    }

    const now = new Date();
    const cutoff = this.getExpirationCutoff(now);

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

        const unreadCount = await this.prisma.chatMessage.count({
          where: {
            conversationId: conv.id,
            receiverId: myProfileId,
            isRead: false,
            createdAt: { gte: cutoff },
          },
        });

        const activeInterestId = activeConnectionByPartner.get(partnerProfileId) ?? null;
        const lastMsgDate = conv.lastMessageAt ? new Date(conv.lastMessageAt) : null;
        const hasNonExpiredLastMsg = Boolean(
          conv.lastMessage &&
            lastMsgDate &&
            !Number.isNaN(lastMsgDate.getTime()) &&
            lastMsgDate.getTime() >= cutoff.getTime(),
        );

        return {
          id: conv.id,
          partnerProfileId,
          partnerProfile,
          lastMessage: hasNonExpiredLastMsg ? conv.lastMessage : null,
          lastMessageAt: hasNonExpiredLastMsg && lastMsgDate ? lastMsgDate.toISOString() : null,
          unreadCount,
          isConnectionActive: Boolean(activeInterestId),
          interestId: activeInterestId,
          serverTime: now.toISOString(),
          disappearingMessagesSeconds: CHAT_MESSAGE_TTL_SECONDS,
          createdAt: conv.createdAt instanceof Date ? conv.createdAt.toISOString() : conv.createdAt,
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

    // Purge messages older than 1 hour before returning the room state
    await this.purgeExpiredMessages([conversationId]);

    const now = new Date();
    const cutoff = this.getExpirationCutoff(now);

    // Mark active incoming messages as read
    await this.prisma.chatMessage.updateMany({
      where: {
        conversationId,
        receiverId: myProfileId,
        isRead: false,
        createdAt: { gte: cutoff },
      },
      data: { isRead: true },
    });

    const messages = await this.prisma.chatMessage.findMany({
      where: {
        conversationId,
        createdAt: { gte: cutoff },
      },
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
      disappearingMessagesSeconds: CHAT_MESSAGE_TTL_SECONDS,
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

    // Clean any expired >1h messages in this conversation before appending
    await this.purgeExpiredMessages([conversationId]);

    // Use a single canonical UTC timestamp for both chatMessage and chatConversation
    // to prevent any DB-vs-Node timezone drift.
    const now = new Date();
    const trimmedContent = dto.content.trim();

    const message = await this.prisma.chatMessage.create({
      data: {
        conversationId,
        senderId: myProfileId,
        receiverId: targetReceiverId!,
        content: trimmedContent,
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
    const cutoff = this.getExpirationCutoff();
    return this.prisma.chatMessage.updateMany({
      where: {
        conversationId,
        receiverId: myProfile.id,
        isRead: false,
        createdAt: { gte: cutoff },
      },
      data: { isRead: true },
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

    // Delete messages first to be clean across all DB configurations
    await this.prisma.chatMessage.deleteMany({
      where: { conversationId },
    });

    await this.prisma.chatConversation.delete({
      where: { id: conversationId },
    });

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

    await this.prisma.chatMessage.delete({
      where: { id: messageId },
    });

    // Update conversation's lastMessage to the latest remaining non-expired message
    const cutoff = this.getExpirationCutoff();
    const lastRemaining = await this.prisma.chatMessage.findFirst({
      where: {
        conversationId,
        createdAt: { gte: cutoff },
      },
      orderBy: { createdAt: "desc" },
    });

    await this.prisma.chatConversation.update({
      where: { id: conversationId },
      data: {
        lastMessage: lastRemaining?.content || null,
        lastMessageAt: lastRemaining?.createdAt || null,
      },
    });

    this.logger.log(`Deleted message ${messageId} in conversation ${conversationId} by user ${userId}`);

    return {
      success: true,
      message: "Message deleted successfully",
    };
  }
}
