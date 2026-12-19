import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Request,
  UseGuards,
  Res,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { AuthService } from "./auth.service";
import { UsersService } from "../users/users.service";
import { OtpService } from "../otp/otp.service";
import {
  SendProfileContactOtpDto,
  SendRegistrationOtpDto,
  VerifyProfileContactOtpDto,
  VerifyRegistrationOtpDto,
} from "../otp/dto/otp.dto";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";
import {
  ForgotPasswordDto,
  VerifyResetCodeDto,
  ResetPasswordDto,
  UpdatePasswordDto,
} from "./dto/password-reset.dto";
import { JwtAuthGuard } from "./guards/jwt-auth.guard";
import { Public } from "./decorators/public.decorator";

import { Response } from "express";

@ApiTags("Authentication")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly usersService: UsersService,
    private readonly otpService: OtpService,
  ) {}

  @Post("register/send-otp")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Send OTP to mobile (DLT SMS) and email for registration" })
  @ApiResponse({ status: 200, description: "Verification codes dispatched" })
  @ApiResponse({ status: 409, description: "Phone or email already registered" })
  @ApiResponse({ status: 429, description: "Too many attempts or lockout active" })
  async sendRegistrationOtp(
    @Request() req: any,
    @Body() dto: SendRegistrationOtpDto,
  ) {
    const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
    return this.otpService.sendRegistrationOtp(
      dto,
      Array.isArray(ip) ? ip[0] : ip,
    );
  }

  @Post("register/send-codes")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Alias for send-otp" })
  async sendRegistrationCodes(
    @Request() req: any,
    @Body() dto: SendRegistrationOtpDto,
  ) {
    return this.sendRegistrationOtp(req, dto);
  }

  @Post("register/verify-otp")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Verify mobile OTP and email OTP, return registrationToken" })
  @ApiResponse({ status: 200, description: "Verification successful, token returned" })
  @ApiResponse({ status: 400, description: "Invalid code or expired" })
  @ApiResponse({ status: 429, description: "Exceeded 4 attempts, locked out" })
  async verifyRegistrationOtp(@Body() dto: VerifyRegistrationOtpDto) {
    return this.otpService.verifyRegistrationOtp(dto);
  }

  @Post("register/verify-codes")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Alias for verify-otp" })
  async verifyRegistrationCodes(@Body() dto: VerifyRegistrationOtpDto) {
    return this.verifyRegistrationOtp(dto);
  }

  @Post("profile/send-contact-otp")
  @Public()
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Send OTP to user's mobile and email for profile contact verification" })
  async sendProfileContactOtp(@Request() req: any, @Body() dto: SendProfileContactOtpDto) {
    const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
    const userId = req.user?.sub || req.user?.id || dto.userId;
    return this.otpService.sendProfileContactOtp(
      userId,
      dto,
      Array.isArray(ip) ? ip[0] : ip,
    );
  }

  @Post("profile/verify-contact-otp")
  @Public()
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Verify mobile OTP and email OTP for profile contact verification" })
  async verifyProfileContactOtp(@Request() req: any, @Body() dto: VerifyProfileContactOtpDto) {
    const userId = req.user?.sub || req.user?.id || dto.userId;
    return this.otpService.verifyProfileContactOtp(userId, dto);
  }

  @Post("register")
  @ApiOperation({ summary: "Register a new user" })
  @ApiResponse({
    status: 201,
    description: "User successfully registered",
    schema: {
      example: {
        id: "123e4567-e89b-12d3-a456-426614174000",
        email: "user@example.com",
        role: "USER",
        status: "ACTIVE",
        createdAt: "2026-09-09T12:00:00.000Z",
        updatedAt: "2026-09-09T12:00:00.000Z",
      },
    },
  })
  @ApiResponse({ status: 400, description: "Validation failed" })
  @ApiResponse({ status: 409, description: "User already exists" })
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "User login" })
  @ApiResponse({
    status: 200,
    description:
      "Login successful, sets HTTP-only cookie and returns user data",
  })
  @ApiResponse({ status: 400, description: "Validation failed" })
  @ApiResponse({ status: 401, description: "Invalid credentials" })
  @ApiResponse({ status: 429, description: "Temporarily locked due to repeated failed attempts" })
  async login(
    @Request() req: any,
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawIp =
      req?.headers?.["x-real-ip"] ||
      req?.headers?.["cf-connecting-ip"] ||
      req?.headers?.["x-forwarded-for"] ||
      req?.socket?.remoteAddress ||
      req?.ip ||
      "";
    const clientIp = Array.isArray(rawIp)
      ? rawIp[0]
      : String(rawIp).split(",")[0].trim();

    const headerPlatform = String(req?.headers?.["x-client-platform"] || "")
      .trim()
      .toLowerCase();
    const effectiveDto: LoginDto = {
      ...dto,
      clientPlatform:
        dto.clientPlatform ||
        (headerPlatform === "mobile" || headerPlatform === "web"
          ? (headerPlatform as "mobile" | "web")
          : undefined),
    };

    const authResult = await this.authService.login(effectiveDto, clientIp);

    res.cookie("admin_token", authResult.accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000, // 1 day
    });

    return {
      message: "Login successful",
      user: authResult.user,
      accessToken: authResult.accessToken, // Retained for Flutter compatibility
      ...(authResult.refreshToken ? { refreshToken: authResult.refreshToken } : {}),
      tokenType: "Bearer",
      expiresIn: authResult.expiresIn,
    };
  }

  @Post("refresh-mobile")
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      "Silently renew long-lived session tokens for mobile app clients only (accepts refreshToken or valid mobile Bearer token)",
  })
  @ApiResponse({ status: 200, description: "Mobile session tokens refreshed" })
  @ApiResponse({ status: 401, description: "Unauthorized access" })
  async refreshMobileSession(
    @Request() req: any,
    @Body("refreshToken") refreshToken?: string,
  ) {
    const headerPlatform = String(req?.headers?.["x-client-platform"] || "")
      .trim()
      .toLowerCase();
    const hasRefreshToken =
      typeof refreshToken === "string" && refreshToken.trim().length > 0;

    if (!hasRefreshToken && headerPlatform !== "mobile") {
      throw new ForbiddenException(
        "Mobile session refresh is only available for mobile app clients.",
      );
    }

    const authHeader = String(req?.headers?.["authorization"] || "");
    const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : undefined;

    return this.authService.refreshMobileSession({
      refreshToken: hasRefreshToken ? refreshToken.trim() : undefined,
      bearerToken,
    });
  }

  @Post("logout")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "User logout" })
  @ApiResponse({ status: 200, description: "Logout successful" })
  async logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie("admin_token");
    return { message: "Logout successful" };
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get current authenticated user profile" })
  @ApiResponse({
    status: 200,
    description: "Authenticated user profile details",
    schema: {
      example: {
        id: "123e4567-e89b-12d3-a456-426614174000",
        email: "user@example.com",
        role: "USER",
        status: "ACTIVE",
        createdAt: "2026-09-09T12:00:00.000Z",
        updatedAt: "2026-09-09T12:00:00.000Z",
      },
    },
  })
  @ApiResponse({ status: 401, description: "Unauthorized access" })
  async getProfile(@Request() req: any) {
    const userId = req.user?.sub || req.user?.id;
    return this.authService.getMe(userId);
  }

  @Post("forgot-password")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Request password reset code using registered email or mobile number",
  })
  @ApiResponse({ status: 200, description: "Verification code sent" })
  @ApiResponse({ status: 404, description: "No account found" })
  @ApiResponse({ status: 429, description: "Too many attempts or lockout active" })
  async forgotPassword(@Request() req: any, @Body() dto: ForgotPasswordDto) {
    const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
    return this.authService.forgotPassword(
      dto,
      Array.isArray(ip) ? ip[0] : ip,
    );
  }

  @Post("verify-reset-code")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Verify password reset code",
  })
  @ApiResponse({ status: 200, description: "Verification code is valid" })
  @ApiResponse({ status: 400, description: "Invalid or expired code" })
  async verifyResetCode(@Body() dto: VerifyResetCodeDto) {
    return this.authService.verifyResetCode(dto);
  }

  @Post("reset-password")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Set new password using verified reset code",
  })
  @ApiResponse({ status: 200, description: "Password reset successful" })
  @ApiResponse({ status: 400, description: "Validation error or invalid code" })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("change-password")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Change/Update account password for authenticated user",
  })
  @ApiResponse({ status: 200, description: "Password updated successfully" })
  @ApiResponse({ status: 400, description: "Current password incorrect or validation error" })
  @ApiResponse({ status: 401, description: "Unauthorized access" })
  async changePassword(@Request() req: any, @Body() dto: UpdatePasswordDto) {
    return this.authService.updatePassword(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post("update-password")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Change/Update account password alias",
  })
  async updatePassword(@Request() req: any, @Body() dto: UpdatePasswordDto) {
    return this.authService.updatePassword(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Delete("account/me")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Permanently delete user account and all associated personal data",
  })
  @ApiResponse({
    status: 200,
    description: "User account and all data deleted permanently",
  })
  @ApiResponse({ status: 401, description: "Unauthorized access" })
  async deleteMyAccount(@Request() req: any) {
    return this.usersService.deleteUserAccount(req.user.id);
  }
}

