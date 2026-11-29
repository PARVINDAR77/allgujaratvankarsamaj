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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const admin_service_1 = require("./admin.service");
const otp_service_1 = require("../otp/otp.service");
const otp_dto_1 = require("../otp/dto/otp.dto");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
const permissions_guard_1 = require("../auth/guards/permissions.guard");
const permissions_decorator_1 = require("../auth/decorators/permissions.decorator");
const permissions_1 = require("../auth/constants/permissions");
let AdminController = class AdminController {
    constructor(adminService, otpService) {
        this.adminService = adminService;
        this.otpService = otpService;
    }
    async getStats() {
        return this.adminService.getDashboardStats();
    }
    async getOtpSummary() {
        return this.otpService.getDailySummary();
    }
    async getOtpTrends(days) {
        const parsedDays = days ? parseInt(days, 10) : 7;
        return this.otpService.getDailyTrends(parsedDays);
    }
    async getOtpLogs(query) {
        return this.otpService.getLogs(query);
    }
    async getReports() {
        return this.adminService.getReports();
    }
    async updateReportStatus(id, status) {
        return this.adminService.updateReportStatus(id, status);
    }
    async getMatches(status, search) {
        return this.adminService.getMatches(status, search);
    }
    async deleteMatch(id) {
        return this.adminService.deleteMatch(id);
    }
    async getHealth() {
        return this.adminService.getHealthStatus();
    }
    async getPendingPhotos() {
        return this.adminService.getPendingPhotos();
    }
    async getShortlists() {
        return this.adminService.getShortlists();
    }
};
exports.AdminController = AdminController;
__decorate([
    (0, permissions_decorator_1.Permissions)(permissions_1.Permission.STATISTICS_VIEW),
    (0, common_1.Get)("stats"),
    (0, swagger_1.ApiOperation)({ summary: "Get high-level admin dashboard statistics" }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminController.prototype, "getStats", null);
__decorate([
    (0, permissions_decorator_1.Permissions)(permissions_1.Permission.AUDIT_READ),
    (0, common_1.Get)("otp-analytics/summary"),
    (0, swagger_1.ApiOperation)({ summary: "Get daily OTP usage metrics and summary for Super Admin" }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminController.prototype, "getOtpSummary", null);
__decorate([
    (0, permissions_decorator_1.Permissions)(permissions_1.Permission.AUDIT_READ),
    (0, common_1.Get)("otp-analytics/daily-trends"),
    (0, swagger_1.ApiOperation)({ summary: "Get daily trends for OTP activity over last N days" }),
    __param(0, (0, common_1.Query)("days")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminController.prototype, "getOtpTrends", null);
__decorate([
    (0, permissions_decorator_1.Permissions)(permissions_1.Permission.AUDIT_READ),
    (0, common_1.Get)("otp-analytics/logs"),
    (0, swagger_1.ApiOperation)({ summary: "Get filterable paginated audit logs of all OTP dispatches" }),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [otp_dto_1.AdminOtpQueryDto]),
    __metadata("design:returntype", Promise)
], AdminController.prototype, "getOtpLogs", null);
__decorate([
    (0, permissions_decorator_1.Permissions)(permissions_1.Permission.MEMBERS_READ),
    (0, common_1.Get)("reports"),
    (0, swagger_1.ApiOperation)({ summary: "Get user reports for moderation" }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminController.prototype, "getReports", null);
__decorate([
    (0, permissions_decorator_1.Permissions)(permissions_1.Permission.MEMBERS_UPDATE),
    (0, common_1.Patch)("reports/:id"),
    (0, swagger_1.ApiOperation)({ summary: "Update report status" }),
    __param(0, (0, common_1.Param)("id")),
    __param(1, (0, common_1.Body)("status")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], AdminController.prototype, "updateReportStatus", null);
__decorate([
    (0, permissions_decorator_1.Permissions)(permissions_1.Permission.MEMBERS_READ),
    (0, common_1.Get)("matches"),
    (0, swagger_1.ApiOperation)({ summary: "Get match interaction list" }),
    __param(0, (0, common_1.Query)("status")),
    __param(1, (0, common_1.Query)("search")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], AdminController.prototype, "getMatches", null);
__decorate([
    (0, permissions_decorator_1.Permissions)(permissions_1.Permission.MEMBERS_DELETE),
    (0, common_1.Delete)("matches/:id"),
    (0, swagger_1.ApiOperation)({ summary: "Delete or unlink a match interest" }),
    __param(0, (0, common_1.Param)("id")),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminController.prototype, "deleteMatch", null);
__decorate([
    (0, permissions_decorator_1.Permissions)(permissions_1.Permission.STATISTICS_VIEW),
    (0, common_1.Get)("health"),
    (0, swagger_1.ApiOperation)({ summary: "Get system health status" }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminController.prototype, "getHealth", null);
__decorate([
    (0, permissions_decorator_1.Permissions)(permissions_1.Permission.MEMBERS_READ),
    (0, common_1.Get)("photos/pending"),
    (0, swagger_1.ApiOperation)({ summary: "Get all pending unverified profile photos" }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminController.prototype, "getPendingPhotos", null);
__decorate([
    (0, permissions_decorator_1.Permissions)(permissions_1.Permission.MEMBERS_READ),
    (0, common_1.Get)("shortlists"),
    (0, swagger_1.ApiOperation)({ summary: "Get global shortlists for moderation" }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AdminController.prototype, "getShortlists", null);
exports.AdminController = AdminController = __decorate([
    (0, swagger_1.ApiTags)("Admin"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, permissions_guard_1.PermissionsGuard),
    (0, common_1.Controller)("admin"),
    __metadata("design:paramtypes", [admin_service_1.AdminService,
        otp_service_1.OtpService])
], AdminController);
//# sourceMappingURL=admin.controller.js.map