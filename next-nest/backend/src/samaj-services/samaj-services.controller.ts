import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { SamajServicesService } from "./samaj-services.service";
import { Public } from "../auth/decorators/public.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { Permission } from "../auth/constants/permissions";
import { CreateServicePersonDto } from "./dto/create-service-person.dto";
import { UpdateServicePersonDto } from "./dto/update-service-person.dto";

@ApiTags("Samaj Services")
@Controller()
export class SamajServicesController {
  constructor(private readonly samajServicesService: SamajServicesService) {}

  // ==========================================
  // PUBLIC FLUTTER APP ENDPOINTS
  // ==========================================

  @Public()
  @Get("samaj-services")
  @ApiOperation({
    summary: "Get active Samaj Services for Flutter App & Public Web",
  })
  async getPublicServices(
    @Query("search") search?: string,
    @Query("category") category?: string,
  ) {
    return this.samajServicesService.getPublicServices(search, category);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_MANAGE)
  @Get("samaj-services/maintenance/fix-database")
  @ApiOperation({
    summary: "Protected maintenance endpoint to permanently repair Samaj Services database records",
  })
  async fixDatabase() {
    return this.samajServicesService.fixDatabaseRecords();
  }

  @Public()
  @Get("samaj-services/:id")
  @ApiOperation({ summary: "Get active Samaj Service detail by ID" })
  async getPublicServiceById(@Param("id") id: string) {
    return this.samajServicesService.getPublicServiceById(id);
  }

  @Public()
  @Get("samaj-services/:serviceId/persons")
  @ApiOperation({
    summary: "Get active service persons belonging to selected service ID",
  })
  async getPublicPersonsByServiceId(
    @Param("serviceId") serviceId: string,
    @Query("district") district?: string,
    @Query("taluka") taluka?: string,
    @Query("village") village?: string,
    @Query("search") search?: string,
    @Query("page") page?: number,
    @Query("limit") limit?: number,
  ) {
    return this.samajServicesService.getPublicPersonsByServiceId(serviceId, {
      district,
      taluka,
      village,
      search,
      page: Number(page) || 1,
      limit: Number(limit) || 15,
    });
  }

  @Public()
  @Post("samaj-services/register-person")
  @ApiOperation({
    summary: "Register a business/service person from Flutter App or Public Web",
  })
  async registerPublicServicePerson(@Body() dto: CreateServicePersonDto) {
    return this.samajServicesService.createServicePerson(dto);
  }

  @Public()
  @Get("samaj-services/person/:personId/profile")
  @ApiOperation({
    summary: "Get linked candidate profile ID for a service person",
  })
  async getPersonCandidateProfile(@Param("personId") personId: string) {
    return this.samajServicesService.getPersonCandidateProfile(personId);
  }

  // ==========================================
  // PROTECTED ADMIN PANEL ENDPOINTS (JWT Required)
  // ==========================================

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_READ)
  @Get("admin/samaj-services")
  @ApiOperation({
    summary: "Get all Samaj Services for Admin Panel management",
  })
  async getAdminServices() {
    return this.samajServicesService.getAllAdminServices();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_MANAGE)
  @Post("admin/samaj-services")
  @ApiOperation({ summary: "Create a new Samaj Service from Admin Panel" })
  async createService(@Body() body: any) {
    return this.samajServicesService.createService(body);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_MANAGE)
  @Patch("admin/samaj-services/:id")
  @ApiOperation({
    summary: "Update Samaj Service details or status from Admin Panel",
  })
  async updateService(@Param("id") id: string, @Body() body: any) {
    return this.samajServicesService.updateService(id, body);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_MANAGE)
  @Delete("admin/samaj-services/:id")
  @ApiOperation({ summary: "Delete Samaj Service from Admin Panel" })
  async deleteService(@Param("id") id: string) {
    return this.samajServicesService.deleteService(id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_READ)
  @Get("admin/samaj-services/persons")
  @ApiOperation({
    summary: "Get all service persons for Admin Panel management",
  })
  async getAdminServicePersons(
    @Query("serviceId") serviceId?: string,
    @Query("page") page?: number,
    @Query("limit") limit?: number,
  ) {
    return this.samajServicesService.getAllAdminServicePersons(
      serviceId,
      Number(page) || 1,
      Number(limit) || 15,
    );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_MANAGE)
  @Post("admin/samaj-services/persons")
  @ApiOperation({ summary: "Create a new service person from Admin Panel" })
  async createServicePerson(@Body() dto: CreateServicePersonDto) {
    return this.samajServicesService.createServicePerson(dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_MANAGE)
  @Patch("admin/samaj-services/persons/:id")
  @ApiOperation({ summary: "Update service person details from Admin Panel" })
  async updateServicePerson(
    @Param("id") id: string,
    @Body() dto: UpdateServicePersonDto,
  ) {
    return this.samajServicesService.updateServicePerson(id, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_MANAGE)
  @Delete("admin/samaj-services/persons/:id")
  @ApiOperation({ summary: "Delete service person from Admin Panel" })
  async deleteServicePerson(@Param("id") id: string) {
    return this.samajServicesService.deleteServicePerson(id);
  }
}
