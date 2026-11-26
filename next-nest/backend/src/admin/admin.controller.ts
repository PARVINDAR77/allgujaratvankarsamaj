import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Delete,
  UseGuards,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { AdminService } from "./admin.service";
import { OtpService } from "../otp/otp.service";
import { AdminOtpQueryDto } from "../otp/dto/otp.dto";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { Permission } from "../auth/constants/permissions";
import { Status } from "@prisma/client";

@ApiTags("Admin")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller("admin")
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly otpService: OtpService,
  ) {}

  @Permissions(Permission.STATISTICS_VIEW)
  @Get("stats")
  @ApiOperation({ summary: "Get high-level admin dashboard statistics" })
  async getStats() {
    return this.adminService.getDashboardStats();
  }

  @Permissions(Permission.AUDIT_READ)
  @Get("otp-analytics/summary")
  @ApiOperation({ summary: "Get daily OTP usage metrics and summary for Super Admin" })
  async getOtpSummary() {
    return this.otpService.getDailySummary();
  }

  @Permissions(Permission.AUDIT_READ)
  @Get("otp-analytics/daily-trends")
  @ApiOperation({ summary: "Get daily trends for OTP activity over last N days" })
  async getOtpTrends(@Query("days") days?: string) {
    const parsedDays = days ? parseInt(days, 10) : 7;
    return this.otpService.getDailyTrends(parsedDays);
  }

  @Permissions(Permission.AUDIT_READ)
  @Get("otp-analytics/logs")
  @ApiOperation({ summary: "Get filterable paginated audit logs of all OTP dispatches" })
  async getOtpLogs(@Query() query: AdminOtpQueryDto) {
    return this.otpService.getLogs(query);
  }

  @Permissions(Permission.MEMBERS_READ)
  @Get("reports")
  @ApiOperation({ summary: "Get user reports for moderation" })
  async getReports() {
    return this.adminService.getReports();
  }

  @Permissions(Permission.MEMBERS_UPDATE)
  @Patch("reports/:id")
  @ApiOperation({ summary: "Update report status" })
  async updateReportStatus(
    @Param("id") id: string,
    @Body("status") status: any,
  ) {
    return this.adminService.updateReportStatus(id, status);
  }

  @Permissions(Permission.MEMBERS_READ)
  @Get("matches")
  @ApiOperation({ summary: "Get match interaction list" })
  async getMatches(
    @Query("status") status?: string,
    @Query("search") search?: string,
  ) {
    return this.adminService.getMatches(status, search);
  }

  @Permissions(Permission.MEMBERS_DELETE)
  @Delete("matches/:id")
  @ApiOperation({ summary: "Delete or unlink a match interest" })
  async deleteMatch(@Param("id") id: string) {
    return this.adminService.deleteMatch(id);
  }

  @Permissions(Permission.STATISTICS_VIEW)
  @Get("health")
  @ApiOperation({ summary: "Get system health status" })
  async getHealth() {
    return this.adminService.getHealthStatus();
  }

  @Permissions(Permission.MEMBERS_READ)
  @Get("photos/pending")
  @ApiOperation({ summary: "Get all pending unverified profile photos" })
  async getPendingPhotos() {
    return this.adminService.getPendingPhotos();
  }

  @Permissions(Permission.MEMBERS_READ)
  @Get("shortlists")
  @ApiOperation({ summary: "Get global shortlists for moderation" })
  async getShortlists() {
    return this.adminService.getShortlists();
  }
}

