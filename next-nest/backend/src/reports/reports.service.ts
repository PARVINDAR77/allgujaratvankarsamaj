import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateReportDto } from "./dto/create-report.dto";

const GENERAL_TARGET_SENTINELS = new Set([
  "GENERAL_FEEDBACK",
  "CHILD_SAFETY_FEEDBACK",
  "APP_FEEDBACK",
  "GENERAL",
]);

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async createReport(reporterUserId: string, dto: CreateReportDto) {
    const cleanReason = (dto.reason || "").trim().slice(0, 190);
    if (!cleanReason) {
      throw new BadRequestException("Report reason is required");
    }

    const cleanDetails = dto.details?.trim()
      ? dto.details.trim().slice(0, 190)
      : undefined;

    const rawTarget = (dto.targetProfileId || "").trim();
    const isGeneralReport =
      !rawTarget || GENERAL_TARGET_SENTINELS.has(rawTarget.toUpperCase());

    let resolvedTargetId: string;

    if (isGeneralReport) {
      const lowerReason = cleanReason.toLowerCase();
      const isChildSafety =
        lowerReason.includes("child safety") ||
        lowerReason.includes("csae") ||
        lowerReason.includes("csam") ||
        lowerReason.includes("underage");
      resolvedTargetId = isChildSafety
        ? "CHILD_SAFETY_FEEDBACK"
        : "GENERAL_FEEDBACK";
    } else {
      const targetProfile = await this.prisma.matrimonialProfile.findUnique({
        where: { id: rawTarget },
      });

      if (!targetProfile) {
        throw new BadRequestException("Target profile not found");
      }

      if (targetProfile.userId === reporterUserId) {
        throw new BadRequestException("You cannot report yourself");
      }

      resolvedTargetId = targetProfile.id;
    }

    return this.prisma.report.create({
      data: {
        reporterUserId,
        targetProfileId: resolvedTargetId,
        reason: cleanReason,
        details: cleanDetails,
      },
    });
  }

  async getMyReports(reporterUserId: string) {
    return this.prisma.report.findMany({
      where: { reporterUserId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }
}
