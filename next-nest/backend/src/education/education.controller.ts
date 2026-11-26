import { Controller, Get, Put, Body, UseGuards } from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { EducationService } from "./education.service";
import { UpdateEducationDto } from "./dto/update-education.dto";
import { Public } from "../auth/decorators/public.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { Permission } from "../auth/constants/permissions";

@ApiTags("education")
@Controller()
export class EducationController {
  constructor(private readonly educationService: EducationService) {}

  @Public()
  @Get("education")
  @ApiOperation({
    summary: "Get Education for Better Tomorrow 4-box content for Flutter App",
  })
  async getEducation() {
    return this.educationService.getEducationContent();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_READ)
  @Get("admin/education")
  @ApiOperation({
    summary: "Get Education content for Admin Panel",
  })
  async getAdminEducation() {
    return this.educationService.getEducationContent();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_MANAGE)
  @Put("admin/education")
  @ApiOperation({
    summary: "Update Education content from Admin Panel",
  })
  async updateEducation(@Body() dto: UpdateEducationDto) {
    return this.educationService.updateEducationContent(dto);
  }
}
