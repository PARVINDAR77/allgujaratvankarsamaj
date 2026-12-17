import { BadRequestException } from "@nestjs/common";
import { ReportsService } from "./reports.service";

describe("ReportsService — In-App Feedback & Child Safety Reporting", () => {
  let service: ReportsService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      matrimonialProfile: {
        findUnique: jest.fn(),
      },
      report: {
        create: jest.fn().mockImplementation(({ data }) => ({
          id: "rep-1001",
          status: "OPEN",
          createdAt: new Date("2026-12-17T00:00:00Z"),
          ...data,
        })),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    service = new ReportsService(prisma);
  });

  it("saves a general Child Safety / CSAE in-app report without requiring targetProfileId", async () => {
    const res = await service.createReport("user-1", {
      reason: "Child Safety / Underage / CSAE Concern",
      details: "Suspected underage user reported via in-app feedback form.",
    });

    expect(prisma.matrimonialProfile.findUnique).not.toHaveBeenCalled();
    expect(prisma.report.create).toHaveBeenCalledWith({
      data: {
        reporterUserId: "user-1",
        targetProfileId: "CHILD_SAFETY_FEEDBACK",
        reason: "Child Safety / Underage / CSAE Concern",
        details: "Suspected underage user reported via in-app feedback form.",
      },
    });
    expect(res.id).toBe("rep-1001");
  });

  it("saves general app feedback when targetProfileId is GENERAL_FEEDBACK", async () => {
    await service.createReport("user-2", {
      targetProfileId: "GENERAL_FEEDBACK",
      reason: "App Feedback / Bug / Suggestion",
      details: "Great community app.",
    });

    expect(prisma.matrimonialProfile.findUnique).not.toHaveBeenCalled();
    expect(prisma.report.create).toHaveBeenCalledWith({
      data: {
        reporterUserId: "user-2",
        targetProfileId: "GENERAL_FEEDBACK",
        reason: "App Feedback / Bug / Suggestion",
        details: "Great community app.",
      },
    });
  });

  it("truncates long reason and details safely to fit MySQL VARCHAR(191)", async () => {
    const longText = "A".repeat(450);
    await service.createReport("user-3", {
      reason: longText,
      details: longText,
    });

    const saved = prisma.report.create.mock.calls[0][0].data;
    expect(saved.reason.length).toBeLessThanOrEqual(190);
    expect(saved.details.length).toBeLessThanOrEqual(190);
  });

  it("validates targetProfileId and blocks self-reporting for candidate-specific reports", async () => {
    prisma.matrimonialProfile.findUnique.mockResolvedValueOnce({
      id: "prof-1",
      userId: "user-1",
    });

    await expect(
      service.createReport("user-1", {
        targetProfileId: "prof-1",
        reason: "Fake Profile",
      }),
    ).rejects.toThrow(BadRequestException);

    prisma.matrimonialProfile.findUnique.mockResolvedValueOnce({
      id: "prof-2",
      userId: "user-99",
    });

    const ok = await service.createReport("user-1", {
      targetProfileId: "prof-2",
      reason: "Fake Profile",
      details: "Duplicate account",
    });
    expect(ok.targetProfileId).toBe("prof-2");
  });

  it("rejects unknown explicit targetProfileId", async () => {
    prisma.matrimonialProfile.findUnique.mockResolvedValueOnce(null);

    await expect(
      service.createReport("user-1", {
        targetProfileId: "missing-uuid",
        reason: "Spam",
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
