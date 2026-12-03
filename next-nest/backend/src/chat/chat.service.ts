import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { SendMessageDto } from "./dto/send-message.dto";

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(private readonly prisma: PrismaService) {}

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
          },
        });

        const activeInterestId = activeConnectionByPartner.get(partnerProfileId) ?? null;

        return {
          id: conv.id,
          partnerProfileId,
          partnerProfile,
          lastMessage: conv.lastMessage,
          lastMessageAt: conv.lastMessageAt || conv.updatedAt,
          unreadCount,
          isConnectionActive: Boolean(activeInterestId),
          interestId: activeInterestId,
          createdAt: conv.createdAt,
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

    // Mark incoming messages as read
    await this.prisma.chatMessage.updateMany({
      where: {
        conversationId,
        receiverId: myProfileId,
        isRead: false,
      },
      data: { isRead: true },
    });

    const messages = await this.prisma.chatMessage.findMany({
      where: { conversationId },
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
      messages,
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

    const message = await this.prisma.chatMessage.create({
      data: {
        conversationId,
        senderId: myProfileId,
        receiverId: targetReceiverId!,
        content: dto.content.trim(),
      },
    });

    await this.prisma.chatConversation.update({
      where: { id: conversationId },
      data: {
        lastMessage: dto.content.trim(),
        lastMessageAt: new Date(),
      },
    });

    // Notify Receiver in app
    try {
      const receiverProfile = await this.prisma.matrimonialProfile.findUnique({
        where: { id: targetReceiverId },
      });
      if (receiverProfile?.userId) {
        const senderName = `${myProfile.firstName} ${myProfile.lastName}`.trim();
        await this.prisma.userNotification.create({
          data: {
            userId: receiverProfile.userId,
            title: `💬 નવો સંદેશો: ${senderName}`,
            message: (() => {
              const c = dto.content.trim();
              if (c.startsWith("[IMAGE]")) return "📷 ફોટો મોકલ્યો (Sent a photo)";
              if (c.startsWith("[VIDEO]")) return "🎥 વિડિયો મોકલ્યો (Sent a video)";
              if (c.startsWith("[PDF]")) return "📄 PDF દસ્તાવેજ મોકલ્યો (Sent a document)";
              return c.length > 50 ? `${c.substring(0, 47)}...` : c;
            })(),
            type: "NEW_MESSAGE",
            metadata: JSON.stringify({
              conversationId,
              senderProfileId: myProfileId,
              senderName,
            }),
          },
        });
      }
    } catch (_) {}

    return message;
  }

  async markAsRead(userId: string, conversationId: string) {
    const myProfile = await this.getMyProfile(userId);
    return this.prisma.chatMessage.updateMany({
      where: {
        conversationId,
        receiverId: myProfile.id,
        isRead: false,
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

    // Update conversation's lastMessage to the latest remaining message
    const lastRemaining = await this.prisma.chatMessage.findFirst({
      where: { conversationId },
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
