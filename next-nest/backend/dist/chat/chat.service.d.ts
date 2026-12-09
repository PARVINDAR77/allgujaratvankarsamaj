import { OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { SendMessageDto } from "./dto/send-message.dto";
export declare const CHAT_MESSAGE_TTL_SECONDS = 3600;
export declare const CHAT_MESSAGE_TTL_MS: number;
export declare class ChatService implements OnModuleInit, OnModuleDestroy {
    private readonly prisma;
    private readonly logger;
    private cleanupTimer;
    constructor(prisma: PrismaService);
    onModuleInit(): void;
    onModuleDestroy(): void;
    private getExpirationCutoff;
    private serializeMessage;
    purgeExpiredMessages(conversationIds?: string[]): Promise<number>;
    private getMyProfile;
    getUserConversations(userId: string): Promise<{
        id: string;
        partnerProfileId: string;
        partnerProfile: {
            state: string;
            district: {
                name: string;
                gujaratiName: string;
            };
            firstName: string;
            lastName: string;
            gender: import(".prisma/client").$Enums.Gender;
            maritalStatus: import(".prisma/client").$Enums.MaritalStatus;
            city: string;
            occupation: string;
            designation: string;
            photoUrl: string;
            photos: string;
            id: string;
        };
        lastMessage: string;
        lastMessageAt: string;
        unreadCount: number;
        isConnectionActive: boolean;
        interestId: string;
        serverTime: string;
        disappearingMessagesSeconds: number;
        createdAt: string;
    }[]>;
    getConversationMessages(userId: string, conversationId: string): Promise<{
        conversationId: string;
        myProfileId: string;
        partnerProfile: {
            district: {
                name: string;
                gujaratiName: string;
            };
            firstName: string;
            lastName: string;
            gender: import(".prisma/client").$Enums.Gender;
            maritalStatus: import(".prisma/client").$Enums.MaritalStatus;
            city: string;
            occupation: string;
            designation: string;
            photoUrl: string;
            id: string;
        };
        interestId: string;
        isConnectionActive: boolean;
        serverTime: string;
        disappearingMessagesSeconds: number;
        messages: any[];
    }>;
    getOrCreateConversationWithPartner(userId: string, partnerProfileId: string): Promise<{
        conversationId: string;
        myProfileId: string;
        partnerProfile: {
            district: {
                name: string;
                gujaratiName: string;
            };
            firstName: string;
            lastName: string;
            gender: import(".prisma/client").$Enums.Gender;
            maritalStatus: import(".prisma/client").$Enums.MaritalStatus;
            city: string;
            occupation: string;
            designation: string;
            photoUrl: string;
            id: string;
        };
        interestId: string;
        isConnectionActive: boolean;
        serverTime: string;
        disappearingMessagesSeconds: number;
        messages: any[];
    }>;
    sendMessage(userId: string, dto: SendMessageDto): Promise<any>;
    markAsRead(userId: string, conversationId: string): Promise<import(".prisma/client").Prisma.BatchPayload>;
    deleteConversation(userId: string, conversationId: string): Promise<{
        success: boolean;
        message: string;
    }>;
    clearMessages(userId: string, conversationId: string): Promise<{
        success: boolean;
        message: string;
    }>;
    deleteMessage(userId: string, messageId: string): Promise<{
        success: boolean;
        message: string;
    }>;
}
