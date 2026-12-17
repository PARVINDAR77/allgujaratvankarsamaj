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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReportsService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const GENERAL_TARGET_SENTINELS = new Set([
    "GENERAL_FEEDBACK",
    "CHILD_SAFETY_FEEDBACK",
    "APP_FEEDBACK",
    "GENERAL",
]);
let ReportsService = class ReportsService {
    constructor(prisma) {
        this.prisma = prisma;
    }
    async createReport(reporterUserId, dto) {
        const cleanReason = (dto.reason || "").trim().slice(0, 190);
        if (!cleanReason) {
            throw new common_1.BadRequestException("Report reason is required");
        }
        const cleanDetails = dto.details?.trim()
            ? dto.details.trim().slice(0, 190)
            : undefined;
        const rawTarget = (dto.targetProfileId || "").trim();
        const isGeneralReport = !rawTarget || GENERAL_TARGET_SENTINELS.has(rawTarget.toUpperCase());
        let resolvedTargetId;
        if (isGeneralReport) {
            const lowerReason = cleanReason.toLowerCase();
            const isChildSafety = lowerReason.includes("child safety") ||
                lowerReason.includes("csae") ||
                lowerReason.includes("csam") ||
                lowerReason.includes("underage");
            resolvedTargetId = isChildSafety
                ? "CHILD_SAFETY_FEEDBACK"
                : "GENERAL_FEEDBACK";
        }
        else {
            const targetProfile = await this.prisma.matrimonialProfile.findUnique({
                where: { id: rawTarget },
            });
            if (!targetProfile) {
                throw new common_1.BadRequestException("Target profile not found");
            }
            if (targetProfile.userId === reporterUserId) {
                throw new common_1.BadRequestException("You cannot report yourself");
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
    async getMyReports(reporterUserId) {
        return this.prisma.report.findMany({
            where: { reporterUserId },
            orderBy: { createdAt: "desc" },
            take: 50,
        });
    }
};
exports.ReportsService = ReportsService;
exports.ReportsService = ReportsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], ReportsService);
//# sourceMappingURL=reports.service.js.map