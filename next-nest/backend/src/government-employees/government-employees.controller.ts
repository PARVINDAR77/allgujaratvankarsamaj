import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
  ForbiddenException,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";

import { Role } from "@prisma/client";
import { GovernmentEmployeesService } from "./government-employees.service";
import {
  CreateGovtEmploymentDto,
  UpdateGovtEmploymentDto,
  SubmitVerificationDto,
  GovtEmployeeSearchQueryDto,
  AdminVerifyGovtEmpDto,
  AdminFeatureGovtEmpDto,
  AdminStatusGovtEmpDto,
  CreateDepartmentDto,
  CreateDesignationDto,
} from "./dto/government-employees.dto";

@ApiTags("Government Employees")
@Controller()
export class GovernmentEmployeesController {
  constructor(
    private readonly govtEmployeesService: GovernmentEmployeesService,
  ) {}

  // ==========================================
  // PUBLIC / MEMBER MASTER DATA & SEARCH
  // ==========================================

  @Get("government-employees/departments")
  @ApiOperation({ summary: "Get active government departments & designations" })
  getDepartments() {
    return this.govtEmployeesService.getMasterDepartments();
  }

  @Get("government-employees")
  @ApiOperation({
    summary: "Search & filter verified government employee profiles",
  })
  searchPublic(@Query() query: GovtEmployeeSearchQueryDto) {
    return this.govtEmployeesService.searchPublicGovtEmployees(query);
  }

  @Get("government-employees/featured")
  @ApiOperation({ summary: "Get featured government employee profiles" })
  getFeatured() {
    return this.govtEmployeesService.getFeaturedGovtEmployees();
  }

  // ==========================================
  // AUTHENTICATED MEMBER ENDPOINTS (/me)
  // ==========================================

  @Get("government-employees/me")
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get current user government employment profile" })
  getMyEmployment(@Req() req: any) {
    return this.govtEmployeesService.getMyEmployment(req.user.id);
  }

  @Post("government-employees/me")
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Create current user government employment profile",
  })
  createMyEmployment(@Req() req: any, @Body() dto: CreateGovtEmploymentDto) {
    return this.govtEmployeesService.createMyEmployment(req.user.id, dto);
  }

  @Patch("government-employees/me")
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Update current user government employment profile",
  })
  updateMyEmployment(@Req() req: any, @Body() dto: UpdateGovtEmploymentDto) {
    return this.govtEmployeesService.updateMyEmployment(req.user.id, dto);
  }

  @Post("government-employees/me/verification")
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Submit verification proof document for government employment",
  })
  submitVerification(@Req() req: any, @Body() dto: SubmitVerificationDto) {
    return this.govtEmployeesService.submitMyVerification(req.user.id, dto);
  }

  @Get("government-employees/:id")
  @ApiOperation({
    summary: "Get public details of a verified government employee",
  })
  getPublicById(@Param("id") id: string) {
    return this.govtEmployeesService.getPublicGovtProfileById(id);
  }

  // ==========================================
  // ADMIN PANEL MANAGED ENDPOINTS
  // ==========================================

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("admin/government-employees/stats")
  @ApiOperation({
    summary: "Get Admin dashboard government employee statistics",
  })
  getAdminStats(@Req() req: any) {
    if (req.user?.role !== Role.ADMIN && req.user?.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Administrative access required");
    }
    return this.govtEmployeesService.getAdminStats();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("admin/government-employees")
  @ApiOperation({
    summary: "Get all government employee profiles for Admin review",
  })
  getAdminProfiles(
    @Req() req: any,
    @Query("page") page?: number,
    @Query("limit") limit?: number,
    @Query("status") status?: string,
    @Query("sync") sync?: string,
  ) {
    if (req.user?.role !== Role.ADMIN && req.user?.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Administrative access required");
    }
    const forceSync = sync === "true" || sync === "1";
    return this.govtEmployeesService.getAdminGovtEmployees(
      Number(page) || 1,
      Number(limit) || 15,
      status,
      forceSync,
    );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("admin/government-employees/sync")
  @ApiOperation({
    summary: "Explicitly trigger background government employee synchronization",
  })
  triggerAdminSync(@Req() req: any) {
    if (req.user?.role !== Role.ADMIN && req.user?.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Administrative access required");
    }
    return this.govtEmployeesService.triggerAdminSync();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get("admin/government-employees/sync-status")
  @ApiOperation({
    summary: "Check observable status of government employee synchronization",
  })
  getAdminSyncStatus(@Req() req: any) {
    if (req.user?.role !== Role.ADMIN && req.user?.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Administrative access required");
    }
    return this.govtEmployeesService.getSyncStatus();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch("admin/government-employees/:id/verify")
  @ApiOperation({
    summary: "Approve or Reject government employment verification",
  })
  verifyProfile(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: AdminVerifyGovtEmpDto,
  ) {
    return this.govtEmployeesService.verifyGovtEmployee(id, dto, req.user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch("admin/government-employees/:id/feature")
  @ApiOperation({ summary: "Set government employment featured status" })
  setFeatured(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: AdminFeatureGovtEmpDto,
  ) {
    return this.govtEmployeesService.setGovtEmployeeFeatured(
      id,
      dto,
      req.user.id,
    );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch("admin/government-employees/:id/status")
  @ApiOperation({ summary: "Set government employment active status" })
  setStatus(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: AdminStatusGovtEmpDto,
  ) {
    return this.govtEmployeesService.setGovtEmployeeStatus(
      id,
      dto,
      req.user.id,
    );
  }

  // Admin Master Data CRUD
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("admin/government-departments")
  createDepartment(@Req() req: any, @Body() dto: CreateDepartmentDto) {
    if (req.user?.role !== Role.ADMIN && req.user?.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Administrative access required");
    }
    return this.govtEmployeesService.createDepartment(dto, req.user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch("admin/government-departments/:id")
  updateDepartment(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: Partial<CreateDepartmentDto>,
  ) {
    if (req.user?.role !== Role.ADMIN && req.user?.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Administrative access required");
    }
    return this.govtEmployeesService.updateDepartment(id, dto, req.user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete("admin/government-departments/:id")
  deleteDepartment(@Req() req: any, @Param("id") id: string) {
    if (req.user?.role !== Role.ADMIN && req.user?.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Administrative access required");
    }
    return this.govtEmployeesService.softDeleteDepartment(id, req.user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("admin/government-designations")
  createDesignation(@Req() req: any, @Body() dto: CreateDesignationDto) {
    if (req.user?.role !== Role.ADMIN && req.user?.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Administrative access required");
    }
    return this.govtEmployeesService.createDesignation(dto, req.user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch("admin/government-designations/:id")
  updateDesignation(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: Partial<CreateDesignationDto>,
  ) {
    if (req.user?.role !== Role.ADMIN && req.user?.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Administrative access required");
    }
    return this.govtEmployeesService.updateDesignation(id, dto, req.user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete("admin/government-designations/:id")
  deleteDesignation(@Req() req: any, @Param("id") id: string) {
    if (req.user?.role !== Role.ADMIN && req.user?.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Administrative access required");
    }
    return this.govtEmployeesService.softDeleteDesignation(id, req.user.id);
  }
}
