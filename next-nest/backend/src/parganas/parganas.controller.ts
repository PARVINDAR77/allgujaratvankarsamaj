import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { ParganasService } from "./parganas.service";
import { Public } from "../auth/decorators/public.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { Permissions } from "../auth/decorators/permissions.decorator";
import { Permission } from "../auth/constants/permissions";

@ApiTags("Parganas")
@Controller()
export class ParganasController {
  constructor(private readonly parganasService: ParganasService) {}

  @Public()
  @Get("parganas")
  @ApiOperation({
    summary: "Get list of active parganas for Flutter & public website",
  })
  async getPublicParganas() {
    return this.parganasService.getPublicParganas();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_READ)
  @Get("admin/parganas")
  @ApiOperation({ summary: "Get all parganas for Admin Panel" })
  async getAdminParganas() {
    return this.parganasService.getAllAdminParganas();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_MANAGE)
  @Post("admin/parganas")
  @ApiOperation({ summary: "Create a new pargana region from Admin Panel" })
  async createPargana(@Body() body: any) {
    return this.parganasService.createPargana(body);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_MANAGE)
  @Patch("admin/parganas/:id")
  @ApiOperation({ summary: "Update pargana region details from Admin Panel" })
  async updatePargana(@Param("id") id: string, @Body() body: any) {
    return this.parganasService.updatePargana(id, body);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(Permission.CONTENT_MANAGE)
  @Delete("admin/parganas/:id")
  @ApiOperation({ summary: "Delete pargana region from Admin Panel" })
  async deletePargana(@Param("id") id: string) {
    return this.parganasService.deletePargana(id);
  }
}
