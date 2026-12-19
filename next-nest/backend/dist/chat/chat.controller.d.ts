import { ChatService } from "./chat.service";
import { SendMessageDto } from "./dto/send-message.dto";
export declare class ChatController {
    private readonly chatService;
    constructor(chatService: ChatService);
    getUserConversations(req: any): Promise<{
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
        lastMessage: any;
        lastMessageAt: any;
        unreadCount: number;
        isConnectionActive: boolean;
        interestId: string;
        serverTime: string;
        disappearingMessagesSeconds: number;
        maxRetentionDays: number;
        createdAt: string;
    }[]>;
    getOrCreateConversationWithPartner(req: any, partnerProfileId: string): Promise<{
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
        maxRetentionDays: number;
        maxRetentionSeconds: number;
        messages: any[];
    }>;
    getConversationMessages(req: any, conversationId: string): Promise<{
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
        maxRetentionDays: number;
        maxRetentionSeconds: number;
        messages: any[];
    }>;
    sendMessage(req: any, dto: SendMessageDto): Promise<any>;
    markAsRead(req: any, conversationId: string): Promise<import(".prisma/client").Prisma.BatchPayload>;
    deleteConversation(req: any, conversationId: string): Promise<{
        success: boolean;
        message: string;
    }>;
    clearMessages(req: any, conversationId: string): Promise<{
        success: boolean;
        message: string;
    }>;
    deleteMessage(req: any, messageId: string): Promise<{
        success: boolean;
        message: string;
    }>;
}
