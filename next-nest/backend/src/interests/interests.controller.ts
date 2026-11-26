import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { InterestsService } from "./interests.service";
import { CreateInterestDto } from "./dto/create-interest.dto";

@ApiTags("Interests")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("interests")
export class InterestsController {
  constructor(private readonly interestsService: InterestsService) {}

  @Post()
  @ApiOperation({ summary: "Send an interest to another profile" })
  @ApiResponse({ status: 201, description: "Interest sent successfully" })
  async sendInterestRoot(@Request() req: any, @Body() dto: CreateInterestDto) {
    return this.interestsService.sendInterest(req.user.id, dto);
  }

  @Post("send")
  @ApiOperation({ summary: "Send an interest to another profile" })
  @ApiResponse({ status: 201, description: "Interest sent successfully" })
  async sendInterest(@Request() req: any, @Body() dto: CreateInterestDto) {
    return this.interestsService.sendInterest(req.user.id, dto);
  }

  @Get("status/:targetProfileId")
  @ApiOperation({ summary: "Check connection/interest status with a target profile" })
  async getInterestStatus(
    @Request() req: any,
    @Param("targetProfileId") targetProfileId: string,
  ) {
    return this.interestsService.getInterestStatus(req.user.id, targetProfileId);
  }

  @Patch(":id/accept")
  @ApiOperation({ summary: "Accept a received interest" })
  @ApiResponse({ status: 200, description: "Interest accepted" })
  async acceptInterest(@Request() req: any, @Param("id") interestId: string) {
    return this.interestsService.acceptInterest(req.user.id, interestId);
  }

  @Patch(":id/decline")
  @ApiOperation({ summary: "Decline a received interest" })
  @ApiResponse({ status: 200, description: "Interest declined" })
  async declineInterest(@Request() req: any, @Param("id") interestId: string) {
    return this.interestsService.declineInterest(req.user.id, interestId);
  }

  @Patch(":id/cancel")
  @ApiOperation({ summary: "Cancel a pending sent interest" })
  @ApiResponse({ status: 200, description: "Interest cancelled" })
  async cancelInterest(@Request() req: any, @Param("id") interestId: string) {
    return this.interestsService.cancelInterest(req.user.id, interestId);
  }

  @Patch(":id/disconnect")
  @ApiOperation({ summary: "Refuse / disconnect an accepted connection" })
  @ApiResponse({ status: 200, description: "Connection disconnected" })
  async disconnectInterest(@Request() req: any, @Param("id") interestId: string) {
    return this.interestsService.disconnectInterest(req.user.id, interestId);
  }

  @Get("sent")
  @ApiOperation({ summary: "Get all interests sent by the user" })
  @ApiResponse({ status: 200, description: "List of sent interests" })
  async getSentInterests(@Request() req: any) {
    return this.interestsService.getSentInterests(req.user.id);
  }

  @Get("received")
  @ApiOperation({ summary: "Get all interests received by the user" })
  @ApiResponse({ status: 200, description: "List of received interests" })
  async getReceivedInterests(@Request() req: any) {
    return this.interestsService.getReceivedInterests(req.user.id);
  }

  @Get("mutual")
  @ApiOperation({ summary: "Get all mutual accepted connections" })
  @ApiResponse({ status: 200, description: "List of mutual connections" })
  async getMutualInterests(@Request() req: any) {
    return this.interestsService.getMutualInterests(req.user.id);
  }
}
