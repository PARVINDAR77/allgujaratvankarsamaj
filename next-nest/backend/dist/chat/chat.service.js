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
exports.ChatService = exports.CHAT_MESSAGE_TTL_MS = exports.CHAT_MESSAGE_TTL_SECONDS = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
exports.CHAT_MESSAGE_TTL_SECONDS = 3600;
exports.CHAT_MESSAGE_TTL_MS = exports.CHAT_MESSAGE_TTL_SECONDS * 1000;
const EXPIRED_SWEEP_INTERVAL_MS = 5 * 60 * 1000;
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
    getExpirationCutoff(now = new Date()) {
        return new Date(now.getTime() - exports.CHAT_MESSAGE_TTL_MS);
    }
    serializeMessage(msg, fallbackNow = new Date()) {
        const rawCreatedAt = msg?.createdAt ?? fallbackNow;
        const createdAtDate = rawCreatedAt instanceof Date ? rawCreatedAt : new Date(rawCreatedAt);
        const safeCreatedAt = Number.isNaN(createdAtDate.getTime())
            ? fallbackNow
            : createdAtDate;
        const expiresAtDate = new Date(safeCreatedAt.getTime() + exports.CHAT_MESSAGE_TTL_MS);
        return {
            ...msg,
            createdAt: safeCreatedAt.toISOString(),
            expiresAt: expiresAtDate.toISOString(),
            ttlSeconds: exports.CHAT_MESSAGE_TTL_SECONDS,
        };
    }
    async purgeExpiredMessages(conversationIds) {
        const cutoff = this.getExpirationCutoff();
        const hasFilter = Array.isArray(conversationIds) && conversationIds.length > 0;
        const deleted = await this.prisma.chatMessage.deleteMany({
            where: {
                ...(hasFilter ? { conversationId: { in: conversationIds } } : {}),
                createdAt: { lt: cutoff },
            },
        });
        if (typeof this.prisma.chatConversation?.updateMany === "function") {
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
        const convIds = conversations.map((c) => c.id);
        if (convIds.length > 0) {
            await this.purgeExpiredMessages(convIds);
        }
        const now = new Date();
        const cutoff = this.getExpirationCutoff(now);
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
                    createdAt: { gte: cutoff },
                },
            });
            const activeInterestId = activeConnectionByPartner.get(partnerProfileId) ?? null;
            const lastMsgDate = conv.lastMessageAt ? new Date(conv.lastMessageAt) : null;
            const hasNonExpiredLastMsg = Boolean(conv.lastMessage &&
                lastMsgDate &&
                !Number.isNaN(lastMsgDate.getTime()) &&
                lastMsgDate.getTime() >= cutoff.getTime());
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
                disappearingMessagesSeconds: exports.CHAT_MESSAGE_TTL_SECONDS,
                createdAt: conv.createdAt instanceof Date ? conv.createdAt.toISOString() : conv.createdAt,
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
        await this.purgeExpiredMessages([conversationId]);
        const now = new Date();
        const cutoff = this.getExpirationCutoff(now);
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
            disappearingMessagesSeconds: exports.CHAT_MESSAGE_TTL_SECONDS,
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
        await this.purgeExpiredMessages([conversationId]);
        const now = new Date();
        const trimmedContent = dto.content.trim();
        const message = await this.prisma.chatMessage.create({
            data: {
                conversationId,
                senderId: myProfileId,
                receiverId: targetReceiverId,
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
    async markAsRead(userId, conversationId) {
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
        await this.prisma.chatMessage.delete({
            where: { id: messageId },
        });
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
};
exports.ChatService = ChatService;
exports.ChatService = ChatService = ChatService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], ChatService);
//# sourceMappingURL=chat.service.js.map