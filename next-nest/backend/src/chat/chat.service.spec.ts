import { Test, TestingModule } from "@nestjs/testing";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import {
  CHAT_MAX_RETENTION_DAYS,
  CHAT_MAX_RETENTION_MS,
  CHAT_MESSAGE_TTL_SECONDS,
  CHAT_SEEN_TTL_MS,
  CHAT_SEEN_TTL_SECONDS,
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
        findFirst: jest.fn().mockResolvedValue(null),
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
          isRead: false,
          readAt: null,
          createdAt: new Date(),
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

  describe("Seen-based 1-hour disappearing messages & 60-day maximum retention", () => {
    it("MUST NOT delete an unseen message older than 1 hour; expiresAt must be +60 days until receiver views it", async () => {
      const fiveHoursAgo = new Date(Date.now() - 5 * 60 * 60 * 1000);

      // 1st findMany = purgeExpiredMessages (nothing expired)
      // 2nd findMany = active room messages
      prisma.chatMessage.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            id: "msg-unseen",
            conversationId: "conv-1",
            senderId: "profile-1",
            receiverId: "profile-2",
            content: "Waiting for receiver to see me",
            isRead: false,
            readAt: null,
            createdAt: fiveHoursAgo,
          },
        ]);

      const res = await service.getConversationMessages("user-1", "conv-1");

      expect(prisma.chatMessage.deleteMany).not.toHaveBeenCalled();
      expect(res.disappearingMessagesSeconds).toBe(CHAT_SEEN_TTL_SECONDS);
      expect(res.maxRetentionDays).toBe(CHAT_MAX_RETENTION_DAYS);
      expect(res.messages).toHaveLength(1);
      expect(res.messages[0].isRead).toBe(false);
      expect(res.messages[0].readAt).toBeNull();
      expect(res.messages[0].expiresAt).toBe(
        new Date(fiveHoursAgo.getTime() + CHAT_MAX_RETENTION_MS).toISOString(),
      );
    });

    it("MUST stamp readAt=now only for unread incoming messages when receiver opens chat, and compute expiresAt = readAt + 1 hour", async () => {
      const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000);
      const seenAt = new Date(Date.now() - 10 * 60 * 1000); // seen 10 min ago

      prisma.chatMessage.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            id: "msg-seen",
            conversationId: "conv-1",
            senderId: "profile-2",
            receiverId: "profile-1",
            content: "I was just seen",
            isRead: true,
            readAt: seenAt,
            createdAt: threeHoursAgo,
          },
        ]);

      const res = await service.getConversationMessages("user-1", "conv-1");

      expect(prisma.chatMessage.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            conversationId: "conv-1",
            receiverId: "profile-1",
            isRead: false,
            createdAt: { gte: expect.any(Date) },
          }),
          data: { isRead: true, readAt: expect.any(Date) },
        }),
      );

      expect(res.messages).toHaveLength(1);
      expect(res.messages[0].isRead).toBe(true);
      expect(res.messages[0].readAt).toBe(seenAt.toISOString());
      expect(res.messages[0].expiresAt).toBe(
        new Date(seenAt.getTime() + CHAT_SEEN_TTL_MS).toISOString(),
      );
    });

    it("MUST cap seen expiresAt at createdAt + 60 days if seen near the 60-day boundary", async () => {
      const almostSixtyDaysAgo = new Date(
        Date.now() - CHAT_MAX_RETENTION_MS + 15 * 60 * 1000,
      ); // 15 min left until 60d cap
      const seenNow = new Date();

      prisma.chatMessage.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            id: "msg-cap",
            conversationId: "conv-1",
            senderId: "profile-2",
            receiverId: "profile-1",
            content: "Seen right before 60-day limit",
            isRead: true,
            readAt: seenNow,
            createdAt: almostSixtyDaysAgo,
          },
        ]);

      const res = await service.getConversationMessages("user-1", "conv-1");
      expect(res.messages[0].expiresAt).toBe(
        new Date(almostSixtyDaysAgo.getTime() + CHAT_MAX_RETENTION_MS).toISOString(),
      );
    });

    it("MUST purge expired seen (>1h since readAt) and >60d messages, unlink unreferenced chat media, and keep conversation open with synced preview", async () => {
      const tmpUploads = await fs.mkdtemp(path.join(os.tmpdir(), "agvs-chat-media-"));
      const oldEnvDir = process.env.CHAT_UPLOADS_DIR;
      process.env.CHAT_UPLOADS_DIR = tmpUploads;

      try {
        const mediaFilename = "expired_chat_photo_12345.jpg";
        const mediaPath = path.join(tmpUploads, mediaFilename);
        await fs.writeFile(mediaPath, Buffer.from("fake-image-bytes"));

        const remainingUnseenDate = new Date(Date.now() - 2 * 60 * 60 * 1000);
        prisma.chatMessage.findMany.mockResolvedValueOnce([
          {
            id: "msg-seen-expired",
            conversationId: "conv-1",
            content: `[IMAGE]https://allgujaratvankarsamaj.com/uploads/${mediaFilename}|photo.jpg`,
          },
          {
            id: "msg-60d-expired",
            conversationId: "conv-2",
            content: "Very old unseen text",
          },
        ]);

        // Latest remaining active message for conv-1 is still an unseen message; conv-2 has none
        prisma.chatMessage.findFirst
          .mockResolvedValueOnce({
            id: "msg-unseen-still-alive",
            content: "Unread 2h ago",
            createdAt: remainingUnseenDate,
          })
          .mockResolvedValueOnce(null)
          // media reference check in chatMessage
          .mockResolvedValueOnce(null);

        const { deletedCount, syncedPreviews } = await service.purgeExpiredMessages();

        expect(deletedCount).toBe(2);
        expect(prisma.chatMessage.deleteMany).toHaveBeenCalledWith({
          where: { id: { in: ["msg-seen-expired", "msg-60d-expired"] } },
        });
        // Conversation threads must NEVER be deleted — only previews synced
        expect(prisma.chatConversation.delete).not.toHaveBeenCalled();
        expect(syncedPreviews.get("conv-1")).toEqual({
          lastMessage: "Unread 2h ago",
          lastMessageAt: remainingUnseenDate,
        });
        expect(syncedPreviews.get("conv-2")).toEqual({
          lastMessage: null,
          lastMessageAt: null,
        });

        // Media file must have been deleted from disk
        await expect(fs.access(mediaPath)).rejects.toThrow();
      } finally {
        process.env.CHAT_UPLOADS_DIR = oldEnvDir;
        await fs.rm(tmpUploads, { recursive: true, force: true });
      }
    });

    it("MUST keep unseen lastMessage (>1h old, <60d old) visible in getUserConversations and clear lastMessage older than 60d", async () => {
      const fiveHoursAgo = new Date(Date.now() - 5 * 60 * 60 * 1000);
      const seventyDaysAgo = new Date(Date.now() - 70 * 24 * 60 * 60 * 1000);

      prisma.chatConversation.findMany.mockResolvedValueOnce([
        {
          ...mockConversation,
          id: "conv-unseen",
          lastMessage: "Unread 5 hours ago",
          lastMessageAt: fiveHoursAgo,
        },
        {
          ...mockConversation,
          id: "conv-60d",
          lastMessage: "Expired 70 days ago",
          lastMessageAt: seventyDaysAgo,
        },
      ]);
      prisma.chatMessage.findMany.mockResolvedValueOnce([]);

      const list = await service.getUserConversations("user-1");

      expect(list[0].lastMessage).toBe("Unread 5 hours ago");
      expect(list[0].lastMessageAt).toBe(fiveHoursAgo.toISOString());
      expect(list[1].lastMessage).toBeNull();
      expect(list[1].lastMessageAt).toBeNull();
      expect(list[0].disappearingMessagesSeconds).toBe(CHAT_MESSAGE_TTL_SECONDS);
      expect(list[0].maxRetentionDays).toBe(CHAT_MAX_RETENTION_DAYS);
    });

    it("MUST persist unseen message (isRead: false, readAt: null) with +60d expiresAt on sendMessage and NOT insert userNotification", async () => {
      prisma.matchInterest.findFirst.mockResolvedValueOnce({
        id: "int-active",
        senderProfileId: "profile-1",
        receiverProfileId: "profile-2",
        status: "ACCEPTED",
      });
      prisma.chatMessage.findMany.mockResolvedValueOnce([]);
      prisma.chatMessage.create.mockImplementationOnce(({ data }: any) =>
        Promise.resolve({
          id: "msg-utc",
          ...data,
        }),
      );

      const sent = await service.sendMessage("user-1", {
        conversationId: "conv-1",
        content: "Synced message",
      });

      const createArg = prisma.chatMessage.create.mock.calls[0][0].data;
      const updateArg = prisma.chatConversation.update.mock.calls[0][0].data;
      expect(createArg.isRead).toBe(false);
      expect(createArg.readAt).toBeNull();
      expect(createArg.createdAt).toBeInstanceOf(Date);
      expect(updateArg.lastMessageAt).toBeInstanceOf(Date);
      expect(createArg.createdAt.getTime()).toBe(updateArg.lastMessageAt.getTime());
      expect(sent.createdAt).toBe(createArg.createdAt.toISOString());
      expect(sent.readAt).toBeNull();
      expect(sent.expiresAt).toBe(
        new Date(createArg.createdAt.getTime() + CHAT_MAX_RETENTION_MS).toISOString(),
      );
      expect(prisma.userNotification.create).not.toHaveBeenCalled();
    });
  });
});
