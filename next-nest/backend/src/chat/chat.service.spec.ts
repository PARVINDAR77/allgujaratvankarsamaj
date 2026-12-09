import { Test, TestingModule } from "@nestjs/testing";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import {
  CHAT_MESSAGE_TTL_MS,
  CHAT_MESSAGE_TTL_SECONDS,
  ChatService,
} from "./chat.service";
import { PrismaService } from "../prisma/prisma.service";

describe("ChatService", () => {
  let service: ChatService;
  let prisma: any;

  const mockMyProfile = {
    id: "profile-1",
    userId: "user-1",
    firstName: "Test",
    lastName: "User",
  };

  const mockOtherProfile = {
    id: "profile-2",
    userId: "user-2",
    firstName: "Other",
    lastName: "User",
  };

  const mockConversation = {
    id: "conv-1",
    participant1Id: "profile-1",
    participant2Id: "profile-2",
    lastMessage: "Hello",
    lastMessageAt: new Date(),
    updatedAt: new Date(),
    createdAt: new Date(),
  };

  beforeEach(async () => {
    prisma = {
      matrimonialProfile: {
        findUnique: jest.fn().mockImplementation(({ where }) => {
          if (where.userId === "user-1") return Promise.resolve(mockMyProfile);
          if (where.id === "profile-2") return Promise.resolve(mockOtherProfile);
          return Promise.resolve(null);
        }),
      },
      chatConversation: {
        findUnique: jest.fn().mockResolvedValue(mockConversation),
        findMany: jest.fn().mockResolvedValue([mockConversation]),
        create: jest.fn().mockResolvedValue(mockConversation),
        delete: jest.fn().mockResolvedValue(mockConversation),
        update: jest.fn().mockResolvedValue(mockConversation),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      matchInterest: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      userNotification: {
        create: jest.fn().mockResolvedValue({ id: "notif-1" }),
      },
      chatMessage: {
        create: jest.fn().mockResolvedValue({
          id: "msg-new",
          conversationId: "conv-1",
          senderId: "profile-1",
          receiverId: "profile-2",
          content: "Hello",
        }),
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
        delete: jest.fn().mockResolvedValue({ id: "msg-1" }),
        findUnique: jest.fn().mockResolvedValue({
          id: "msg-1",
          conversationId: "conv-1",
          senderId: "profile-1",
          receiverId: "profile-2",
          content: "Hello",
          conversation: mockConversation,
        }),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<ChatService>(ChatService);
  });

  describe("deleteConversation", () => {
    it("should successfully delete a conversation and its messages when user is participant", async () => {
      const result = await service.deleteConversation("user-1", "conv-1");
      expect(result.success).toBe(true);
      expect(prisma.chatMessage.deleteMany).toHaveBeenCalledWith({
        where: { conversationId: "conv-1" },
      });
      expect(prisma.chatConversation.delete).toHaveBeenCalledWith({
        where: { id: "conv-1" },
      });
    });

    it("should throw ForbiddenException if user is not a participant", async () => {
      prisma.chatConversation.findUnique.mockResolvedValueOnce({
        id: "conv-1",
        participant1Id: "profile-x",
        participant2Id: "profile-y",
      });

      await expect(service.deleteConversation("user-1", "conv-1")).rejects.toThrow(
        ForbiddenException,
      );
    });

    it("should throw NotFoundException if conversation does not exist", async () => {
      prisma.chatConversation.findUnique.mockResolvedValueOnce(null);

      await expect(service.deleteConversation("user-1", "non-existent")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("clearMessages", () => {
    it("should clear all messages and reset conversation lastMessage", async () => {
      const result = await service.clearMessages("user-1", "conv-1");
      expect(result.success).toBe(true);
      expect(prisma.chatMessage.deleteMany).toHaveBeenCalledWith({
        where: { conversationId: "conv-1" },
      });
      expect(prisma.chatConversation.update).toHaveBeenCalledWith({
        where: { id: "conv-1" },
        data: {
          lastMessage: null,
          lastMessageAt: null,
        },
      });
    });
  });

  describe("deleteMessage", () => {
    it("should delete a message and update lastMessage on conversation", async () => {
      const result = await service.deleteMessage("user-1", "msg-1");
      expect(result.success).toBe(true);
      expect(prisma.chatMessage.delete).toHaveBeenCalledWith({
        where: { id: "msg-1" },
      });
      expect(prisma.chatConversation.update).toHaveBeenCalled();
    });

    it("should throw ForbiddenException if user is neither sender nor participant", async () => {
      prisma.chatMessage.findUnique.mockResolvedValueOnce({
        id: "msg-1",
        conversationId: "conv-1",
        senderId: "stranger",
        receiverId: "other",
        conversation: {
          participant1Id: "stranger",
          participant2Id: "other",
        },
      });

      await expect(service.deleteMessage("user-1", "msg-1")).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe("connection-gated messaging cutoff", () => {
    it("MUST allow sendMessage when an ACCEPTED connection exists", async () => {
      prisma.matchInterest.findFirst.mockResolvedValueOnce({
        id: "int-active",
        senderProfileId: "profile-1",
        receiverProfileId: "profile-2",
        status: "ACCEPTED",
      });

      const msg = await service.sendMessage("user-1", {
        conversationId: "conv-1",
        content: "Hello friend!",
      });

      expect(msg.id).toBe("msg-new");
      expect(prisma.chatMessage.create).toHaveBeenCalled();
    });

    it("MUST reject sendMessage with ForbiddenException once connection is removed/disconnected", async () => {
      prisma.matchInterest.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.sendMessage("user-1", {
          conversationId: "conv-1",
          content: "Should be blocked",
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(prisma.chatMessage.create).not.toHaveBeenCalled();
    });

    it("MUST return isConnectionActive: false and interestId: null in getConversationMessages when disconnected", async () => {
      prisma.matchInterest.findFirst.mockResolvedValueOnce(null);

      const res = await service.getConversationMessages("user-1", "conv-1");

      expect(res.isConnectionActive).toBe(false);
      expect(res.interestId).toBeNull();
    });

    it("MUST return accurate isConnectionActive status in getUserConversations", async () => {
      prisma.matchInterest.findMany.mockResolvedValueOnce([]);

      const listDisconnected = await service.getUserConversations("user-1");
      expect(listDisconnected[0].isConnectionActive).toBe(false);
      expect(listDisconnected[0].interestId).toBeNull();

      prisma.matchInterest.findMany.mockResolvedValueOnce([
        {
          id: "int-99",
          senderProfileId: "profile-2",
          receiverProfileId: "profile-1",
        },
      ]);

      const listActive = await service.getUserConversations("user-1");
      expect(listActive[0].isConnectionActive).toBe(true);
      expect(listActive[0].interestId).toBe("int-99");
    });
  });

  describe("1-hour disappearing messages & canonical UTC timestamps", () => {
    it("MUST purge messages older than 1 hour and clear stale conversation preview on getConversationMessages", async () => {
      const recentDate = new Date(Date.now() - 10 * 60 * 1000); // 10 min ago
      prisma.chatMessage.findMany.mockResolvedValueOnce([
        {
          id: "msg-fresh",
          conversationId: "conv-1",
          senderId: "profile-1",
          receiverId: "profile-2",
          content: "Fresh hello",
          isRead: false,
          createdAt: recentDate,
        },
      ]);

      const res = await service.getConversationMessages("user-1", "conv-1");

      // Must purge expired messages (< 1h cutoff) for this conversation
      expect(prisma.chatMessage.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            conversationId: { in: ["conv-1"] },
            createdAt: { lt: expect.any(Date) },
          }),
        }),
      );
      expect(prisma.chatConversation.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: { in: ["conv-1"] },
            lastMessageAt: { lt: expect.any(Date) },
          }),
          data: { lastMessage: null, lastMessageAt: null },
        }),
      );

      // Must return canonical ISO-8601 UTC timestamps and exact +1h expiresAt
      expect(res.disappearingMessagesSeconds).toBe(CHAT_MESSAGE_TTL_SECONDS);
      expect(res.serverTime).toMatch(/Z$/);
      expect(res.messages).toHaveLength(1);
      expect(res.messages[0].createdAt).toBe(recentDate.toISOString());
      expect(res.messages[0].expiresAt).toBe(
        new Date(recentDate.getTime() + CHAT_MESSAGE_TTL_MS).toISOString(),
      );
    });

    it("MUST hide expired lastMessage/lastMessageAt (>1h old) in getUserConversations", async () => {
      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
      prisma.chatConversation.findMany.mockResolvedValueOnce([
        {
          ...mockConversation,
          lastMessage: "Old expired message",
          lastMessageAt: twoHoursAgo,
        },
      ]);

      const list = await service.getUserConversations("user-1");

      expect(list[0].lastMessage).toBeNull();
      expect(list[0].lastMessageAt).toBeNull();
      expect(list[0].disappearingMessagesSeconds).toBe(CHAT_MESSAGE_TTL_SECONDS);
    });

    it("MUST persist identical explicit UTC createdAt & lastMessageAt on sendMessage and NOT insert userNotification", async () => {
      prisma.matchInterest.findFirst.mockResolvedValueOnce({
        id: "int-active",
        senderProfileId: "profile-1",
        receiverProfileId: "profile-2",
        status: "ACCEPTED",
      });
      prisma.chatMessage.create.mockImplementationOnce(({ data }: any) =>
        Promise.resolve({
          id: "msg-utc",
          ...data,
          isRead: false,
        }),
      );

      const sent = await service.sendMessage("user-1", {
        conversationId: "conv-1",
        content: "Synced message",
      });

      const createArg = prisma.chatMessage.create.mock.calls[0][0].data;
      const updateArg = prisma.chatConversation.update.mock.calls[0][0].data;
      expect(createArg.createdAt).toBeInstanceOf(Date);
      expect(updateArg.lastMessageAt).toBeInstanceOf(Date);
      expect(createArg.createdAt.getTime()).toBe(updateArg.lastMessageAt.getTime());
      expect(sent.createdAt).toBe(createArg.createdAt.toISOString());
      expect(sent.expiresAt).toBe(
        new Date(createArg.createdAt.getTime() + CHAT_MESSAGE_TTL_MS).toISOString(),
      );
      expect(prisma.userNotification.create).not.toHaveBeenCalled();
    });
  });
});
