import { Test, TestingModule } from "@nestjs/testing";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { InterestsService } from "./interests.service";
import { PrismaService } from "../prisma/prisma.service";

describe("InterestsService - Authorization & Self-Accept Prevention", () => {
  let service: InterestsService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      matrimonialProfile: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
      },
      matchInterest: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
      },
      chatConversation: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
      userNotification: {
        create: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InterestsService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<InterestsService>(InterestsService);
  });

  describe("acceptInterest security boundary", () => {
    it("MUST reject sender attempt to self-accept own pending interest (CRITICAL FIX)", async () => {
      // Caller is Sender User (id: "user-sender") whose profile is "profile-sender"
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-sender",
        userId: "user-sender",
      });

      // The interest has senderProfileId = "profile-sender" and receiverProfileId = "profile-receiver"
      prisma.matchInterest.findUnique.mockResolvedValue({
        id: "interest-123",
        senderProfileId: "profile-sender",
        receiverProfileId: "profile-receiver",
        status: "PENDING",
      });

      await expect(
        service.acceptInterest("user-sender", "interest-123"),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.acceptInterest("user-sender", "interest-123"),
      ).rejects.toThrow(
        /તમને મળેલી સંબંધ વિનંતીઓ જ તમે સ્વીકારી શકો છો|You can only accept connection requests sent directly to you/,
      );

      // Verify update was never called
      expect(prisma.matchInterest.update).not.toHaveBeenCalled();
    });

    it("MUST allow legitimate receiver to accept a pending interest", async () => {
      // Caller is Receiver User (id: "user-receiver") whose profile is "profile-receiver"
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-receiver",
        userId: "user-receiver",
      });

      prisma.matchInterest.findUnique.mockResolvedValue({
        id: "interest-123",
        senderProfileId: "profile-sender",
        receiverProfileId: "profile-receiver",
        status: "PENDING",
      });

      prisma.matchInterest.update.mockResolvedValue({
        id: "interest-123",
        senderProfileId: "profile-sender",
        receiverProfileId: "profile-receiver",
        status: "ACCEPTED",
      });

      prisma.chatConversation.findUnique.mockResolvedValue(null);
      prisma.chatConversation.create.mockResolvedValue({
        id: "conv-123",
        participant1Id: "profile-receiver",
        participant2Id: "profile-sender",
      });

      const result = await service.acceptInterest("user-receiver", "interest-123");

      expect(prisma.matchInterest.update).toHaveBeenCalledWith({
        where: { id: "interest-123" },
        data: { status: "ACCEPTED" },
      });
      expect(result.status).toBe("ACCEPTED");
    });

    it("MUST reject acceptance if interest is not in PENDING state", async () => {
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-receiver",
        userId: "user-receiver",
      });

      prisma.matchInterest.findUnique.mockResolvedValue({
        id: "interest-123",
        senderProfileId: "profile-sender",
        receiverProfileId: "profile-receiver",
        status: "ACCEPTED",
      });

      await expect(
        service.acceptInterest("user-receiver", "interest-123"),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.acceptInterest("user-receiver", "interest-123"),
      ).rejects.toThrow(/Cannot accept interest with status "ACCEPTED"/);
    });

    it("MUST throw NotFoundException if interest record does not exist", async () => {
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-receiver",
        userId: "user-receiver",
      });

      prisma.matchInterest.findUnique.mockResolvedValue(null);

      await expect(
        service.acceptInterest("user-receiver", "non-existent-id"),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe("declineInterest security boundary", () => {
    it("MUST reject non-recipient attempting to decline an interest", async () => {
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-sender",
        userId: "user-sender",
      });

      prisma.matchInterest.findUnique.mockResolvedValue({
        id: "interest-123",
        senderProfileId: "profile-sender",
        receiverProfileId: "profile-receiver",
        status: "PENDING",
      });

      await expect(
        service.declineInterest("user-sender", "interest-123"),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("Universal member connection requests (married, unmarried, any gender)", () => {
    it("MUST allow a MARRIED member to send a connection request to an UNMARRIED member", async () => {
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-married-1",
        userId: "user-married-1",
        firstName: "Ramesh",
        lastName: "Parmar",
        gender: "MALE",
        maritalStatus: "MARRIED",
      });
      prisma.matrimonialProfile.findFirst.mockResolvedValue({
        id: "profile-unmarried-1",
        userId: "user-unmarried-1",
        firstName: "Priya",
        lastName: "Solanki",
        gender: "FEMALE",
        maritalStatus: "NEVER_MARRIED",
      });
      prisma.matchInterest.findMany.mockResolvedValue([]);
      prisma.matchInterest.create.mockResolvedValue({
        id: "int-1",
        senderProfileId: "profile-married-1",
        receiverProfileId: "profile-unmarried-1",
        status: "PENDING",
      });

      const res = await service.sendInterest("user-married-1", {
        targetProfileId: "profile-unmarried-1",
      });

      expect(res.status).toBe("PENDING_SENT");
      expect(prisma.matchInterest.create).toHaveBeenCalledWith({
        data: {
          senderProfileId: "profile-married-1",
          receiverProfileId: "profile-unmarried-1",
          status: "PENDING",
        },
      });
    });

    it("MUST allow an UNMARRIED member to send a connection request to a MARRIED member", async () => {
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-unmarried-2",
        userId: "user-unmarried-2",
        firstName: "Kiran",
        lastName: "Vaghela",
        gender: "FEMALE",
        maritalStatus: "NEVER_MARRIED",
      });
      prisma.matrimonialProfile.findFirst.mockResolvedValue({
        id: "profile-married-2",
        userId: "user-married-2",
        firstName: "Suresh",
        lastName: "Makwana",
        gender: "MALE",
        maritalStatus: "MARRIED",
      });
      prisma.matchInterest.findMany.mockResolvedValue([]);
      prisma.matchInterest.create.mockResolvedValue({
        id: "int-2",
        senderProfileId: "profile-unmarried-2",
        receiverProfileId: "profile-married-2",
        status: "PENDING",
      });

      const res = await service.sendInterest("user-unmarried-2", {
        targetProfileId: "profile-married-2",
      });

      expect(res.status).toBe("PENDING_SENT");
    });

    it("MUST allow MARRIED -> MARRIED and same-gender (MALE -> MALE / FEMALE -> FEMALE) requests", async () => {
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-f1",
        userId: "user-f1",
        firstName: "Meena",
        lastName: "Parmar",
        gender: "FEMALE",
        maritalStatus: "MARRIED",
      });
      prisma.matrimonialProfile.findFirst.mockResolvedValue({
        id: "profile-f2",
        userId: "user-f2",
        firstName: "Rekha",
        lastName: "Solanki",
        gender: "FEMALE",
        maritalStatus: "MARRIED",
      });
      prisma.matchInterest.findMany.mockResolvedValue([]);
      prisma.matchInterest.create.mockResolvedValue({
        id: "int-3",
        senderProfileId: "profile-f1",
        receiverProfileId: "profile-f2",
        status: "PENDING",
      });

      const res = await service.sendInterest("user-f1", {
        targetProfileId: "profile-f2",
      });

      expect(res.status).toBe("PENDING_SENT");
    });

    it("MUST reject self connection requests", async () => {
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-self",
        userId: "user-self",
      });
      prisma.matrimonialProfile.findFirst.mockResolvedValue({
        id: "profile-self",
        userId: "user-self",
      });

      await expect(
        service.sendInterest("user-self", { targetProfileId: "profile-self" }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("Connection removal, re-request lifecycle & tab filtering", () => {
    it("MUST disconnect atomically across both directions via updateMany", async () => {
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-a",
        userId: "user-a",
      });
      prisma.matchInterest.findUnique.mockResolvedValue({
        id: "int-accepted",
        senderProfileId: "profile-a",
        receiverProfileId: "profile-b",
        status: "ACCEPTED",
      });
      prisma.matchInterest.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.disconnectInterest("user-a", "int-accepted");

      expect(res.success).toBe(true);
      expect(res.status).toBe("DECLINED");
      expect(prisma.matchInterest.updateMany).toHaveBeenCalledWith({
        where: {
          OR: [
            { senderProfileId: "profile-a", receiverProfileId: "profile-b" },
            { senderProfileId: "profile-b", receiverProfileId: "profile-a" },
          ],
        },
        data: { status: "DECLINED" },
      });
    });

    it("MUST re-open a DECLINED interest cleanly as PENDING (never auto-accepting) when either user reconnects", async () => {
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-b",
        userId: "user-b",
        firstName: "B",
        lastName: "User",
      });
      prisma.matrimonialProfile.findFirst.mockResolvedValue({
        id: "profile-a",
        userId: "user-a",
        firstName: "A",
        lastName: "User",
      });
      // Previously A sent to B, later disconnected (DECLINED)
      prisma.matchInterest.findMany.mockResolvedValue([
        {
          id: "int-old",
          senderProfileId: "profile-a",
          receiverProfileId: "profile-b",
          status: "DECLINED",
        },
      ]);
      prisma.matchInterest.update.mockResolvedValue({
        id: "int-old",
        senderProfileId: "profile-b",
        receiverProfileId: "profile-a",
        status: "PENDING",
      });

      const res = await service.sendInterest("user-b", {
        targetProfileId: "profile-a",
      });

      expect(res.status).toBe("PENDING_SENT");
      expect(prisma.matchInterest.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "int-old" },
          data: expect.objectContaining({
            senderProfileId: "profile-b",
            receiverProfileId: "profile-a",
            status: "PENDING",
          }),
        }),
      );
    });

    it("MUST filter getReceivedInterests strictly to PENDING status", async () => {
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-recv",
        userId: "user-recv",
      });
      prisma.matchInterest.findMany.mockResolvedValue([]);
      prisma.matrimonialProfile.findMany = jest.fn().mockResolvedValue([]);

      await service.getReceivedInterests("user-recv");

      expect(prisma.matchInterest.findMany).toHaveBeenCalledWith({
        where: { receiverProfileId: "profile-recv", status: "PENDING" },
        orderBy: { createdAt: "desc" },
      });
    });

    it("MUST filter getSentInterests to PENDING and ACCEPTED only (excluding DECLINED)", async () => {
      prisma.matrimonialProfile.findUnique.mockResolvedValue({
        id: "profile-send",
        userId: "user-send",
      });
      prisma.matchInterest.findMany.mockResolvedValue([]);
      prisma.matrimonialProfile.findMany = jest.fn().mockResolvedValue([]);

      await service.getSentInterests("user-send");

      expect(prisma.matchInterest.findMany).toHaveBeenCalledWith({
        where: {
          senderProfileId: "profile-send",
          status: { in: ["PENDING", "ACCEPTED"] },
        },
        orderBy: { createdAt: "desc" },
      });
    });
  });
});
