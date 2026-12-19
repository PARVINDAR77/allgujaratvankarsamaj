"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var ChatService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChatService = exports.CHAT_MESSAGE_TTL_MS = exports.CHAT_MESSAGE_TTL_SECONDS = exports.CHAT_MAX_RETENTION_MS = exports.CHAT_MAX_RETENTION_SECONDS = exports.CHAT_MAX_RETENTION_DAYS = exports.CHAT_SEEN_TTL_MS = exports.CHAT_SEEN_TTL_SECONDS = void 0;
const common_1 = require("@nestjs/common");
const fs = require("fs/promises");
const path = require("path");
const prisma_service_1 = require("../prisma/prisma.service");
exports.CHAT_SEEN_TTL_SECONDS = 3600;
exports.CHAT_SEEN_TTL_MS = exports.CHAT_SEEN_TTL_SECONDS * 1000;
exports.CHAT_MAX_RETENTION_DAYS = 60;
exports.CHAT_MAX_RETENTION_SECONDS = exports.CHAT_MAX_RETENTION_DAYS * 24 * 60 * 60;
exports.CHAT_MAX_RETENTION_MS = exports.CHAT_MAX_RETENTION_SECONDS * 1000;
exports.CHAT_MESSAGE_TTL_SECONDS = exports.CHAT_SEEN_TTL_SECONDS;
exports.CHAT_MESSAGE_TTL_MS = exports.CHAT_SEEN_TTL_MS;
const EXPIRED_SWEEP_INTERVAL_MS = 5 * 60 * 1000;
const CHAT_MEDIA_PREFIXES = ["[IMAGE]", "[VIDEO]", "[PDF]"];
const PROTECTED_KYC_PREFIX_REGEX = /^(?:idproof|id_proof|doc_|verification_|kyc_|proof_)/i;
const SAFE_UPLOAD_FILENAME_REGEX = /^[a-zA-Z0-9._-]+$/;
let ChatService = ChatService_1 = class ChatService {
    constructor(prisma) {
        this.prisma = prisma;
        this.logger = new common_1.Logger(ChatService_1.name);
        this.cleanupTimer = null;
    }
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
    async ensureReadAtColumn() {
        if (typeof this.prisma?.$queryRawUnsafe !== "function" ||
            typeof this.prisma?.$executeRawUnsafe !== "function") {
            return;
        }
        try {
            const rows = await this.prisma.$queryRawUnsafe(`SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chat_messages' AND COLUMN_NAME = 'read_at'`);
            if (!Array.isArray(rows) || rows.length === 0) {
                await this.prisma.$executeRawUnsafe(`ALTER TABLE \`chat_messages\` ADD COLUMN \`read_at\` datetime(3) DEFAULT NULL`);
                this.logger.log("Added missing chat_messages.read_at column safely.");
            }
        }
        catch (err) {
            this.logger.warn(`chat_messages.read_at schema check skipped: ${err?.message || err}`);
        }
    }
    getSeenExpirationCutoff(now = new Date()) {
        return new Date(now.getTime() - exports.CHAT_SEEN_TTL_MS);
    }
    getMaxRetentionCutoff(now = new Date()) {
        return new Date(now.getTime() - exports.CHAT_MAX_RETENTION_MS);
    }
    buildExpiredMessagesWhere(now, conversationIds) {
        const seenCutoff = this.getSeenExpirationCutoff(now);
        const maxCutoff = this.getMaxRetentionCutoff(now);
        const hasFilter = Array.isArray(conversationIds) && conversationIds.length > 0;
        return {
            ...(hasFilter ? { conversationId: { in: conversationIds } } : {}),
            OR: [
                { createdAt: { lt: maxCutoff } },
                { isRead: true, readAt: { lt: seenCutoff } },
                { isRead: true, readAt: null, createdAt: { lt: seenCutoff } },
            ],
        };
    }
    buildActiveMessagesWhere(now, conversationId) {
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
    parseValidDate(raw) {
        if (raw == null)
            return null;
        const d = raw instanceof Date ? raw : new Date(raw);
        return Number.isNaN(d.getTime()) ? null : d;
    }
    serializeMessage(msg, fallbackNow = new Date()) {
        const safeCreatedAt = this.parseValidDate(msg?.createdAt) ?? fallbackNow;
        const isRead = msg?.isRead === true || msg?.isRead === 1;
        const safeReadAt = isRead ? this.parseValidDate(msg?.readAt) : null;
        const maxExpiresAt = new Date(safeCreatedAt.getTime() + exports.CHAT_MAX_RETENTION_MS);
        let expiresAtDate;
        if (isRead && safeReadAt) {
            const seenExpiresAt = new Date(safeReadAt.getTime() + exports.CHAT_SEEN_TTL_MS);
            expiresAtDate =
                seenExpiresAt.getTime() < maxExpiresAt.getTime()
                    ? seenExpiresAt
                    : maxExpiresAt;
        }
        else if (isRead) {
            expiresAtDate = new Date(safeCreatedAt.getTime() + exports.CHAT_SEEN_TTL_MS);
        }
        else {
            expiresAtDate = maxExpiresAt;
        }
        return {
            ...msg,
            isRead,
            readAt: safeReadAt ? safeReadAt.toISOString() : null,
            createdAt: safeCreatedAt.toISOString(),
            expiresAt: expiresAtDate.toISOString(),
            ttlSeconds: exports.CHAT_SEEN_TTL_SECONDS,
            maxRetentionDays: exports.CHAT_MAX_RETENTION_DAYS,
            maxRetentionSeconds: exports.CHAT_MAX_RETENTION_SECONDS,
        };
    }
    extractChatMediaFilenames(contents) {
        const filenames = new Set();
        for (const raw of contents) {
            if (typeof raw !== "string")
                continue;
            const trimmed = raw.trim();
            const matchedPrefix = CHAT_MEDIA_PREFIXES.find((p) => trimmed.startsWith(p));
            if (!matchedPrefix)
                continue;
            const body = trimmed.slice(matchedPrefix.length);
            const sepIdx = body.indexOf("|");
            const rawUrl = (sepIdx >= 0 ? body.slice(0, sepIdx) : body).trim();
            if (!rawUrl)
                continue;
            let urlPath = rawUrl;
            if (/^https?:\/\//i.test(rawUrl)) {
                try {
                    urlPath = new URL(rawUrl).pathname;
                }
                catch {
                    continue;
                }
            }
            const uploadMatch = urlPath.match(/^\/(?:api\/v1\/)?uploads\/([^/?#]+)$/i);
            if (!uploadMatch)
                continue;
            const filename = path.basename(uploadMatch[1]);
            if (!filename ||
                filename.includes("..") ||
                !SAFE_UPLOAD_FILENAME_REGEX.test(filename) ||
                PROTECTED_KYC_PREFIX_REGEX.test(filename)) {
                continue;
            }
            filenames.add(filename);
        }
        return Array.from(filenames);
    }
    async cleanupUnreferencedMediaFiles(filenames) {
        if (!filenames.length)
            return 0;
        const uploadDirs = Array.from(new Set([
            process.env.CHAT_UPLOADS_DIR,
            path.join(process.cwd(), "uploads"),
        ].filter((d) => Boolean(d && d.trim()))));
        let removedCount = 0;
        for (const filename of filenames) {
            if (!filename ||
                filename.includes("..") ||
                !SAFE_UPLOAD_FILENAME_REGEX.test(filename) ||
                PROTECTED_KYC_PREFIX_REGEX.test(filename)) {
                continue;
            }
            try {
                if (typeof this.prisma.chatMessage?.findFirst === "function") {
                    const stillInChat = await this.prisma.chatMessage.findFirst({
                        where: { content: { contains: filename } },
                        select: { id: true },
                    });
                    if (stillInChat) {
                        continue;
                    }
                }
                if (typeof this.prisma.matrimonialProfile?.findFirst === "function") {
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
                    }
                    catch (err) {
                        if (err?.code !== "ENOENT") {
                            this.logger.warn(`Could not delete expired chat media ${filename}: ${err?.message || err}`);
                        }
                    }
                }
            }
            catch (err) {
                this.logger.warn(`Chat media cleanup check skipped for ${filename}: ${err?.message || err}`);
            }
        }
        return removedCount;
    }
    async syncConversationPreviews(conversationIds, now) {
        const synced = new Map();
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
            if (typeof this.prisma.chatConversation?.update === "function") {
                try {
                    await this.prisma.chatConversation.update({
                        where: { id: convId },
                        data: { lastMessage, lastMessageAt },
                    });
                }
                catch (err) {
                    this.logger.warn(`Failed to sync conversation preview for ${convId}: ${err?.message || err}`);
                }
            }
        }
        return synced;
    }
    async purgeExpiredMessages(conversationIds, now = new Date()) {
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
        const expiredIds = expiredMessages.map((m) => m.id).filter(Boolean);
        const affectedConvIds = Array.from(new Set(expiredMessages.map((m) => m.conversationId).filter(Boolean)));
        const mediaFilenames = this.extractChatMediaFilenames(expiredMessages.map((m) => m.content));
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
    async getMyProfile(userId) {
        const profile = await this.prisma.matrimonialProfile.findUnique({
            where: { userId },
        });
        if (!profile) {
            throw new common_1.BadRequestException("You must have an active candidate profile to use chat");
        }
        return profile;
    }
    async getUserConversations(userId) {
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
        const convIds = conversations.map((c) => c.id);
        const purgeResult = convIds.length > 0
            ? await this.purgeExpiredMessages(convIds, now)
            : { deletedCount: 0, syncedPreviews: new Map() };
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
        const activeConnectionByPartner = new Map();
        for (const conn of activeConnections) {
            const pid = conn.senderProfileId === myProfileId
                ? conn.receiverProfileId
                : conn.senderProfileId;
            activeConnectionByPartner.set(pid, conn.id);
        }
        const results = await Promise.all(conversations.map(async (conv) => {
            const partnerProfileId = conv.participant1Id === myProfileId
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
                    createdAt: { gte: maxCutoff },
                },
            });
            const activeInterestId = activeConnectionByPartner.get(partnerProfileId) ?? null;
            const synced = purgeResult.syncedPreviews.get(conv.id);
            const effectiveLastMessage = synced ? synced.lastMessage : conv.lastMessage;
            const effectiveLastMessageAt = synced
                ? synced.lastMessageAt
                : this.parseValidDate(conv.lastMessageAt);
            const hasValidLastMsg = Boolean(effectiveLastMessage &&
                effectiveLastMessageAt &&
                effectiveLastMessageAt.getTime() >= maxCutoff.getTime());
            return {
                id: conv.id,
                partnerProfileId,
                partnerProfile,
                lastMessage: hasValidLastMsg ? effectiveLastMessage : null,
                lastMessageAt: hasValidLastMsg && effectiveLastMessageAt
                    ? effectiveLastMessageAt.toISOString()
                    : null,
                unreadCount,
                isConnectionActive: Boolean(activeInterestId),
                interestId: activeInterestId,
                serverTime: now.toISOString(),
                disappearingMessagesSeconds: exports.CHAT_SEEN_TTL_SECONDS,
                maxRetentionDays: exports.CHAT_MAX_RETENTION_DAYS,
                createdAt: conv.createdAt instanceof Date
                    ? conv.createdAt.toISOString()
                    : conv.createdAt,
            };
        }));
        return results;
    }
    async getConversationMessages(userId, conversationId) {
        const myProfile = await this.getMyProfile(userId);
        const myProfileId = myProfile.id;
        const conv = await this.prisma.chatConversation.findUnique({
            where: { id: conversationId },
        });
        if (!conv) {
            throw new common_1.NotFoundException("Conversation not found");
        }
        if (conv.participant1Id !== myProfileId &&
            conv.participant2Id !== myProfileId) {
            throw new common_1.ForbiddenException("You do not have access to this conversation");
        }
        const now = new Date();
        const maxCutoff = this.getMaxRetentionCutoff(now);
        await this.purgeExpiredMessages([conversationId], now);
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
        const partnerProfileId = conv.participant1Id === myProfileId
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
            disappearingMessagesSeconds: exports.CHAT_SEEN_TTL_SECONDS,
            maxRetentionDays: exports.CHAT_MAX_RETENTION_DAYS,
            maxRetentionSeconds: exports.CHAT_MAX_RETENTION_SECONDS,
            messages: messages.map((m) => this.serializeMessage(m, now)),
        };
    }
    async getOrCreateConversationWithPartner(userId, partnerProfileId) {
        const myProfile = await this.getMyProfile(userId);
        const myProfileId = myProfile.id;
        if (myProfileId === partnerProfileId) {
            throw new common_1.BadRequestException("You cannot start a chat with yourself");
        }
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
            throw new common_1.ForbiddenException("You can only chat after a connection request is accepted");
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
    async sendMessage(userId, dto) {
        const myProfile = await this.getMyProfile(userId);
        const myProfileId = myProfile.id;
        let conversationId = dto.conversationId;
        let targetReceiverId = dto.receiverProfileId;
        if (conversationId) {
            const conv = await this.prisma.chatConversation.findUnique({
                where: { id: conversationId },
            });
            if (!conv) {
                throw new common_1.NotFoundException("Conversation not found");
            }
            if (conv.participant1Id !== myProfileId && conv.participant2Id !== myProfileId) {
                throw new common_1.ForbiddenException("Not authorized in this conversation");
            }
            targetReceiverId =
                conv.participant1Id === myProfileId
                    ? conv.participant2Id
                    : conv.participant1Id;
        }
        else if (targetReceiverId) {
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
                    throw new common_1.ForbiddenException("You can only chat after connection request is accepted");
                }
                conv = await this.prisma.chatConversation.create({
                    data: {
                        participant1Id: p1,
                        participant2Id: p2,
                    },
                });
            }
            conversationId = conv.id;
        }
        else {
            throw new common_1.BadRequestException("Either conversationId or receiverProfileId must be provided");
        }
        const activeConnection = await this.prisma.matchInterest.findFirst({
            where: {
                OR: [
                    { senderProfileId: myProfileId, receiverProfileId: targetReceiverId },
                    { senderProfileId: targetReceiverId, receiverProfileId: myProfileId },
                ],
                status: "ACCEPTED",
            },
        });
        if (!activeConnection) {
            throw new common_1.ForbiddenException("આ સભ્ય સાથેનો સંબંધ રદ થયેલ છે, જેથી વાતચીત બંધ કરવામાં આવી છે (Connection has been refused/disconnected. Messaging has been stopped.)");
        }
        const now = new Date();
        await this.purgeExpiredMessages([conversationId], now);
        const trimmedContent = dto.content.trim();
        const message = await this.prisma.chatMessage.create({
            data: {
                conversationId,
                senderId: myProfileId,
                receiverId: targetReceiverId,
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
    async markAsRead(userId, conversationId) {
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
    async deleteConversation(userId, conversationId) {
        const myProfile = await this.getMyProfile(userId);
        const conv = await this.prisma.chatConversation.findUnique({
            where: { id: conversationId },
        });
        if (!conv) {
            throw new common_1.NotFoundException("Conversation not found");
        }
        if (conv.participant1Id !== myProfile.id &&
            conv.participant2Id !== myProfile.id) {
            throw new common_1.ForbiddenException("You do not have access to delete this conversation");
        }
        const existingMessages = await this.prisma.chatMessage.findMany({
            where: { conversationId },
            select: { content: true },
        });
        const mediaFilenames = this.extractChatMediaFilenames((existingMessages || []).map((m) => m.content));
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
    async clearMessages(userId, conversationId) {
        const myProfile = await this.getMyProfile(userId);
        const conv = await this.prisma.chatConversation.findUnique({
            where: { id: conversationId },
        });
        if (!conv) {
            throw new common_1.NotFoundException("Conversation not found");
        }
        if (conv.participant1Id !== myProfile.id &&
            conv.participant2Id !== myProfile.id) {
            throw new common_1.ForbiddenException("You do not have access to clear this conversation");
        }
        const existingMessages = await this.prisma.chatMessage.findMany({
            where: { conversationId },
            select: { content: true },
        });
        const mediaFilenames = this.extractChatMediaFilenames((existingMessages || []).map((m) => m.content));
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
    async deleteMessage(userId, messageId) {
        const myProfile = await this.getMyProfile(userId);
        const message = await this.prisma.chatMessage.findUnique({
            where: { id: messageId },
            include: { conversation: true },
        });
        if (!message) {
            throw new common_1.NotFoundException("Message not found");
        }
        if (message.senderId !== myProfile.id &&
            message.conversation.participant1Id !== myProfile.id &&
            message.conversation.participant2Id !== myProfile.id) {
            throw new common_1.ForbiddenException("You do not have permission to delete this message");
        }
        const conversationId = message.conversationId;
        const mediaFilenames = this.extractChatMediaFilenames([message.content]);
        await this.prisma.chatMessage.delete({
            where: { id: messageId },
        });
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
};
exports.ChatService = ChatService;
exports.ChatService = ChatService = ChatService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], ChatService);
//# sourceMappingURL=chat.service.js.map