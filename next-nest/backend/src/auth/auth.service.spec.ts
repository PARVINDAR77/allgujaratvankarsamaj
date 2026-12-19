import { Test, TestingModule } from "@nestjs/testing";
import { ConflictException, HttpException, HttpStatus, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcrypt";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { Role, Status, ProfileStatus } from "@prisma/client";
import { AuthService } from "./auth.service";
import { UsersService } from "../users/users.service";
import { PrismaService } from "../prisma/prisma.service";
import { OtpService } from "../otp/otp.service";

describe("AuthService Security & Regression Tests", () => {
  let authService: AuthService;
  let usersService: Partial<Record<keyof UsersService, jest.Mock>>;
  let jwtService: Partial<Record<keyof JwtService, jest.Mock>>;
  let configService: Partial<Record<keyof ConfigService, jest.Mock>>;
  let prismaService: any;

  const validPlainPassword = "StrongSecretPassword123!";
  let storedHash: string;

  beforeAll(async () => {
    storedHash = await bcrypt.hash(validPlainPassword, 10);
  });

  beforeEach(async () => {
    usersService = {
      findById: jest.fn(),
      findByEmail: jest.fn(),
      findByPhone: jest.fn(),
      createUser: jest.fn(),
    };

    jwtService = {
      sign: jest.fn().mockImplementation((payload: any) =>
        payload?.type === "mobile_refresh"
          ? "mocked.mobile.refresh.token"
          : "mocked.jwt.token",
      ),
      verify: jest.fn(),
    };

    configService = {
      get: jest.fn().mockImplementation((key: string, def?: any) => def ?? "1d"),
    };

    prismaService = {
      matrimonialProfile: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
      },
      user: {
        update: jest.fn(),
      },
    };

    const otpService = {
      sendRegistrationOtp: jest.fn(),
      verifyRegistrationOtp: jest.fn(),
      consumeRegistrationToken: jest.fn().mockResolvedValue(true),
      sendForgotPasswordOtp: jest.fn().mockResolvedValue({
        success: true,
        message: "Code sent",
        target: "9104082237",
        maskedContact: "91******37",
        channel: "SMS",
        expiresInSeconds: 600,
        resendCooldownSeconds: 60,
        maxAttempts: 4,
      }),
      verifyResetOtp: jest.fn().mockResolvedValue({
        success: true,
        verified: true,
        resetToken: "rst_mock_token_123",
      }),
      consumeResetToken: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersService },
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: configService },
        { provide: PrismaService, useValue: prismaService },
        { provide: OtpService, useValue: otpService },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
  });

  describe("VULN-AUTH-01 Remediation Verification", () => {
    it("MUST reject incorrect password with UnauthorizedException and NEVER issue token", async () => {
      const activeUser = {
        id: "user-123",
        email: "member@vankarsamaj.org",
        phone: "9876543210",
        passwordHash: storedHash,
        role: Role.USER,
        status: Status.ACTIVE,
      };

      (usersService.findByEmail as jest.Mock).mockResolvedValue(activeUser);

      await expect(
        authService.login({
          email: "member@vankarsamaj.org",
          password: "WrongPasswordAttempt!",
        }),
      ).rejects.toThrow(UnauthorizedException);

      // Verify token was NEVER signed
      expect(jwtService.sign).not.toHaveBeenCalled();

      // Verify password hash in database was NEVER mutated
      expect(prismaService.user.update).not.toHaveBeenCalled();
      expect(activeUser.passwordHash).toBe(storedHash);
    });

    it("MUST reject unknown accounts with UnauthorizedException and NEVER auto-provision a user", async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(null);
      (usersService.findByPhone as jest.Mock).mockResolvedValue(null);

      await expect(
        authService.login({
          email: "unknown.account@example.test",
          password: "SomePassword123!",
        }),
      ).rejects.toThrow(UnauthorizedException);

      // Verify createUser was NEVER called
      expect(usersService.createUser).not.toHaveBeenCalled();
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it("MUST reject inactive / suspended accounts", async () => {
      const inactiveUser = {
        id: "user-suspended",
        email: "suspended@vankarsamaj.org",
        phone: "9876543211",
        passwordHash: storedHash,
        role: Role.USER,
        status: Status.INACTIVE,
      };

      (usersService.findByEmail as jest.Mock).mockResolvedValue(inactiveUser);

      await expect(
        authService.login({
          email: "suspended@vankarsamaj.org",
          password: validPlainPassword,
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it("MUST successfully authenticate valid credentials and issue JWT with correct claims", async () => {
      const activeUser = {
        id: "admin-001",
        email: "superadmin@vankarsamaj.org",
        phone: "9876543212",
        passwordHash: storedHash,
        role: Role.SUPER_ADMIN,
        status: Status.ACTIVE,
      };

      (usersService.findByEmail as jest.Mock).mockResolvedValue(activeUser);
      (prismaService.matrimonialProfile.findUnique as jest.Mock).mockResolvedValue({
        id: "profile-admin",
        firstName: "Super",
        lastName: "Admin",
        status: ProfileStatus.APPROVED,
        isVerified: true,
      });

      const result = await authService.login({
        email: "superadmin@vankarsamaj.org",
        password: validPlainPassword,
      });

      expect(result).toBeDefined();
      expect(result.accessToken).toBe("mocked.jwt.token");
      expect(result.user.email).toBe("superadmin@vankarsamaj.org");
      expect(result.user.role).toBe(Role.SUPER_ADMIN);

      // Verify JWT claims passed to sign()
      expect(jwtService.sign).toHaveBeenCalledWith({
        sub: "admin-001",
        email: "superadmin@vankarsamaj.org",
        role: Role.SUPER_ADMIN,
        permissions: [],
        isVerified: true,
        hasProfile: true,
      });
    });

    it("MUST authenticate valid credentials using 10-digit mobile phone number", async () => {
      const activeUser = {
        id: "user-mobile-001",
        email: "mobile@vankarsamaj.org",
        phone: "9876543213",
        passwordHash: storedHash,
        role: Role.USER,
        status: Status.ACTIVE,
      };

      (usersService.findByPhone as jest.Mock).mockResolvedValue(activeUser);
      (prismaService.matrimonialProfile.findUnique as jest.Mock).mockResolvedValue(null);

      const result = await authService.login({
        phone: "9876543213",
        password: validPlainPassword,
      });

      expect(result).toBeDefined();
      expect(result.accessToken).toBe("mocked.jwt.token");
      expect(result.user.id).toBe("user-mobile-001");
      expect(jwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({ sub: "user-mobile-001" }),
      );
    });
  });

  describe("Registration Flow Security", () => {
    it("MUST reject registration with ConflictException if email is already registered", async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue({ id: "existing-user", isEmailVerified: true });

      await expect(
        authService.register({
          email: "existing@vankarsamaj.org",
          password: "NewPassword123!",
        }),
      ).rejects.toThrow(ConflictException);

      expect(usersService.createUser).not.toHaveBeenCalled();
    });

    it("MUST reject registration with ConflictException if email is already in a MatrimonialProfile", async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(null);
      (prismaService.matrimonialProfile.findFirst as jest.Mock).mockResolvedValue({ id: "profile-with-email" });

      await expect(
        authService.register({
          email: "profile.email@vankarsamaj.org",
          password: "NewPassword123!",
        }),
      ).rejects.toThrow(ConflictException);

      expect(usersService.createUser).not.toHaveBeenCalled();
    });

    it("MUST reject registration with ConflictException if phone number is already registered", async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(null);
      (prismaService.matrimonialProfile.findFirst as jest.Mock).mockResolvedValue(null);
      (usersService.findByPhone as jest.Mock).mockResolvedValue({ id: "existing-phone-user", isPhoneVerified: true });

      await expect(
        authService.register({
          email: "new.user@vankarsamaj.org",
          phone: "9876543210",
          password: "NewPassword123!",
        }),
      ).rejects.toThrow(ConflictException);

      expect(usersService.createUser).not.toHaveBeenCalled();
    });

    it("MUST hash password with bcrypt and return sanitized user without passwordHash", async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(null);
      (prismaService.matrimonialProfile.findFirst as jest.Mock).mockResolvedValue(null);
      (usersService.findByPhone as jest.Mock).mockResolvedValue(null);

      (usersService.createUser as jest.Mock).mockImplementation(async (userData) => ({
        id: "created-user-01",
        email: userData.email,
        phone: userData.phone,
        passwordHash: userData.passwordHash,
        role: Role.USER,
        status: Status.ACTIVE,
      }));

      const result = await authService.register({
        email: "brand.new@vankarsamaj.org",
        phone: "9876543219",
        password: "SuperSecretPassword123!",
      });

      expect(result).toBeDefined();
      expect(result.id).toBe("created-user-01");
      expect(result.email).toBe("brand.new@vankarsamaj.org");
      // Password hash MUST NOT be exposed in registration response
      expect((result as any).passwordHash).toBeUndefined();
      expect(usersService.createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "brand.new@vankarsamaj.org",
          phone: "9876543219",
          passwordHash: expect.stringMatching(/^\$2[aby]?\$\d+\$/),
        }),
      );
    });
  });

  describe("Forgot & Reset Password Workflow", () => {
    it("MUST generate OTP code when user exists with email", async () => {
      (usersService.findByPhone as jest.Mock).mockResolvedValue(null);
      (usersService.findByEmail as jest.Mock).mockResolvedValue({
        id: "user-100",
        email: "test.candidate@vankarsamaj.org",
        phone: "9104082237",
        status: Status.ACTIVE,
      });

      const res = await authService.forgotPassword({
        identifier: "test.candidate@vankarsamaj.org",
      });

      expect(res.success).toBe(true);
      expect(res.maskedContact).toBeDefined();
    });

    it("MUST verify valid OTP code and reset password", async () => {
      (usersService.findByPhone as jest.Mock).mockResolvedValue({
        id: "user-100",
        email: "test.candidate@vankarsamaj.org",
        phone: "9104082237",
        status: Status.ACTIVE,
      });

      const forgotRes = await authService.forgotPassword({
        identifier: "9104082237",
      });
      expect(forgotRes.success).toBe(true);

      const verifyRes = await authService.verifyResetCode({
        identifier: "9104082237",
        code: "123456",
      });
      expect(verifyRes.success).toBe(true);

      const resetRes = await authService.resetPassword({
        identifier: "9104082237",
        code: "rst_mock_token_123",
        newPassword: "BrandNewSecurePassword123!",
      });
      expect(resetRes.success).toBe(true);
      expect(prismaService.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "user-100" },
          data: expect.objectContaining({
            passwordHash: expect.stringMatching(/^\$2[aby]?\$\d+\$/),
          }),
        }),
      );
    });
  });

  describe("Progressive Escalating Login Lockout (5->5m, 4->15m, 3->30m, 3->60m)", () => {
    const testUser = {
      id: "user-lock-1",
      email: "admin.locktest@vankarsamaj.org",
      phone: "9876500001",
      passwordHash: "",
      role: Role.ADMIN,
      status: Status.ACTIVE,
    };

    beforeEach(() => {
      testUser.passwordHash = storedHash;
      (usersService.findByEmail as jest.Mock).mockResolvedValue(testUser);
      (usersService.findByPhone as jest.Mock).mockResolvedValue(null);
      (prismaService.matrimonialProfile.findUnique as jest.Mock).mockResolvedValue(null);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("MUST lock for 5 minutes on 5th failed attempt, then 15 minutes after 4 failed attempts, then 30m (3), then 60m (3)", async () => {
      let currentTime = 1_750_000_000_000;
      jest.spyOn(Date, "now").mockImplementation(() => currentTime);

      // Stage 0: Attempts 1..4 -> 401 with remainingAttempts 4, 3, 2, 1
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          await authService.login({ email: testUser.email, password: "bad" });
          fail("Expected UnauthorizedException");
        } catch (err: any) {
          expect(err).toBeInstanceOf(UnauthorizedException);
          const resp = err.getResponse();
          expect(resp.remainingAttempts).toBe(5 - attempt);
          expect(resp.maxAttempts).toBe(5);
          expect(resp.nextLockoutMinutes).toBe(5);
        }
      }

      // Stage 0: 5th attempt -> 429 locked for 5 minutes (300s)
      try {
        await authService.login({ email: testUser.email, password: "bad" });
        fail("Expected 429 HttpException");
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        const resp = err.getResponse();
        expect(resp.lockoutStage).toBe(1);
        expect(resp.lockoutDurationMinutes).toBe(5);
        expect(resp.remainingSeconds).toBe(300);
        expect(resp.remainingAttempts).toBe(0);
      }

      // Attempting even with valid password during lock MUST be blocked immediately with 429
      currentTime += 60 * 1000; // 1 min elapsed (4 min remaining)
      try {
        await authService.login({ email: testUser.email, password: validPlainPassword });
        fail("Expected 429 during active lock");
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        expect(err.getResponse().remainingSeconds).toBe(240);
      }

      // Advance past 5-minute lock -> Stage 1 (4 failed attempts -> 15 min lock)
      currentTime += 5 * 60 * 1000;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await authService.login({ email: testUser.email, password: "bad" });
          fail("Expected 401 in stage 1");
        } catch (err: any) {
          expect(err).toBeInstanceOf(UnauthorizedException);
          const resp = err.getResponse();
          expect(resp.remainingAttempts).toBe(4 - attempt);
          expect(resp.maxAttempts).toBe(4);
          expect(resp.nextLockoutMinutes).toBe(15);
          expect(resp.lockoutStage).toBe(1);
        }
      }

      // 4th attempt in Stage 1 -> 15-minute lock (900s)
      try {
        await authService.login({ email: testUser.email, password: "bad" });
        fail("Expected 429 for 15-min lock");
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        const resp = err.getResponse();
        expect(resp.lockoutStage).toBe(2);
        expect(resp.lockoutDurationMinutes).toBe(15);
        expect(resp.remainingSeconds).toBe(900);
      }

      // Advance past 15-minute lock -> Stage 2 (3 failed attempts -> 30 min lock)
      currentTime += 16 * 60 * 1000;
      for (let i = 0; i < 2; i++) {
        await expect(
          authService.login({ email: testUser.email, password: "bad" }),
        ).rejects.toThrow(UnauthorizedException);
      }
      try {
        await authService.login({ email: testUser.email, password: "bad" });
        fail("Expected 429 for 30-min lock");
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        expect(err.getResponse().lockoutStage).toBe(3);
        expect(err.getResponse().lockoutDurationMinutes).toBe(30);
        expect(err.getResponse().remainingSeconds).toBe(1800);
      }

      // Advance past 30-minute lock -> Stage 3 (3 failed attempts -> 60 min lock)
      currentTime += 31 * 60 * 1000;
      for (let i = 0; i < 2; i++) {
        await expect(
          authService.login({ email: testUser.email, password: "bad" }),
        ).rejects.toThrow(UnauthorizedException);
      }
      try {
        await authService.login({ email: testUser.email, password: "bad" });
        fail("Expected 429 for 60-min lock");
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        expect(err.getResponse().lockoutStage).toBe(4);
        expect(err.getResponse().lockoutDurationMinutes).toBe(60);
        expect(err.getResponse().remainingSeconds).toBe(3600);
      }

      // Advance past 60-minute lock & login with valid password -> resets cleanly to Stage 0 (5 attempts)
      currentTime += 61 * 60 * 1000;
      const loginOk = await authService.login({
        email: testUser.email,
        password: validPlainPassword,
      });
      expect(loginOk.accessToken).toBe("mocked.jwt.token");

      // Next single failure MUST be back at Stage 0 (4 remaining of 5, nextLockoutMinutes: 5)
      try {
        await authService.login({ email: testUser.email, password: "bad" });
        fail("Expected 401 back at stage 0");
      } catch (err: any) {
        const resp = err.getResponse();
        expect(resp.remainingAttempts).toBe(4);
        expect(resp.maxAttempts).toBe(5);
        expect(resp.lockoutStage).toBe(0);
        expect(resp.nextLockoutMinutes).toBe(5);
      }
    });

    it("MUST stop random-username spraying from the same real client IP (5 fails -> 5 min, 4 fails -> 15 min)", async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(null);
      let currentTime = 1_750_100_000_000;
      jest.spyOn(Date, "now").mockImplementation(() => currentTime);
      const attackerIp = "203.0.113.42";

      for (let i = 1; i <= 4; i++) {
        await expect(
          authService.login({ email: `fake${i}@attacker.test`, password: "wrong" }, attackerIp),
        ).rejects.toThrow(UnauthorizedException);
      }

      // 5th distinct fake email from same IP MUST trigger 5-minute lock
      try {
        await authService.login({ email: "fake5@attacker.test", password: "wrong" }, attackerIp);
        fail("Expected IP lockout on 5th failed attempt");
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        expect(err.getResponse().lockoutDurationMinutes).toBe(5);
      }

      // Expire 5-minute lock, next 4 distinct fake emails trigger 15-minute lock
      currentTime += 6 * 60 * 1000;
      for (let i = 6; i <= 8; i++) {
        await expect(
          authService.login({ email: `fake${i}@attacker.test`, password: "wrong" }, attackerIp),
        ).rejects.toThrow(UnauthorizedException);
      }
      try {
        await authService.login({ email: "fake9@attacker.test", password: "wrong" }, attackerIp);
        fail("Expected 15-minute IP lockout on 4th attempt in Stage 1");
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        expect(err.getResponse().lockoutDurationMinutes).toBe(15);
      }
    });

    it("MUST clear active account lockout after verified resetPassword", async () => {
      for (let i = 0; i < 4; i++) {
        await expect(
          authService.login({ email: testUser.email, password: "wrong" }),
        ).rejects.toThrow(UnauthorizedException);
      }
      await expect(
        authService.login({ email: testUser.email, password: "wrong" }),
      ).rejects.toThrow(HttpException);

      await authService.resetPassword({
        identifier: testUser.email,
        code: "rst_mock_token_123",
        newPassword: "BrandNewPassword123!",
      });

      const res = await authService.login({
        email: testUser.email,
        password: validPlainPassword,
      });
      expect(res.accessToken).toBe("mocked.jwt.token");
    });

    it("MUST persist lockout state across AuthService restarts when state file is configured", async () => {
      const tmpStateFile = path.join(os.tmpdir(), `agvs_lockout_test_${Date.now()}.json`);
      const persistedConfig = {
        get: jest.fn().mockImplementation((key: string, def?: any) => {
          if (key === "LOGIN_LOCKOUT_STATE_FILE") return tmpStateFile;
          return def ?? "1d";
        }),
      };

      const otpMock = {
        consumeRegistrationToken: jest.fn().mockResolvedValue(true),
      };

      try {
        const svc1 = new AuthService(
          usersService as any,
          jwtService as any,
          persistedConfig as any,
          prismaService,
          otpMock as any,
        );

        for (let i = 0; i < 4; i++) {
          await expect(
            svc1.login({ email: testUser.email, password: "bad" }),
          ).rejects.toThrow(UnauthorizedException);
        }
        await expect(
          svc1.login({ email: testUser.email, password: "bad" }),
        ).rejects.toThrow(HttpException);

        // Simulate Node process restart by creating a brand new AuthService instance
        const svc2 = new AuthService(
          usersService as any,
          jwtService as any,
          persistedConfig as any,
          prismaService,
          otpMock as any,
        );

        try {
          await svc2.login({ email: testUser.email, password: validPlainPassword });
          fail("Expected restarted service to preserve active 5-min lockout");
        } catch (err: any) {
          expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
          expect(err.getResponse().lockoutDurationMinutes).toBe(5);
        }
      } finally {
        if (fs.existsSync(tmpStateFile)) fs.unlinkSync(tmpStateFile);
      }
    });
  });

  describe("Mobile-only one-time persistent session", () => {
    it("MUST issue 365d accessToken and 3650d refreshToken when regular USER logs in from mobile", async () => {
      const mobileUser = {
        id: "mobile-user-1",
        email: "mobile@vankarsamaj.org",
        phone: "9876543211",
        passwordHash: storedHash,
        role: Role.USER,
        status: Status.ACTIVE,
      };
      (usersService.findByEmail as jest.Mock).mockResolvedValue(mobileUser);
      prismaService.matrimonialProfile.findUnique.mockResolvedValue(null);

      const res = await authService.login({
        email: mobileUser.email,
        password: validPlainPassword,
        clientPlatform: "mobile",
      });

      expect(res.expiresIn).toBe("365d");
      expect(res.accessToken).toBe("mocked.jwt.token");
      expect(res.refreshToken).toBe("mocked.mobile.refresh.token");
      expect(jwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({ sub: mobileUser.id, role: Role.USER }),
        { expiresIn: "365d" },
      );
      expect(jwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({ sub: mobileUser.id, type: "mobile_refresh", pf: expect.any(String) }),
        { expiresIn: "3650d" },
      );
    });

    it("MUST keep standard 1d token and NO refreshToken on web login", async () => {
      const webUser = {
        id: "web-user-1",
        email: "web@vankarsamaj.org",
        phone: "9876543212",
        passwordHash: storedHash,
        role: Role.USER,
        status: Status.ACTIVE,
      };
      (usersService.findByEmail as jest.Mock).mockResolvedValue(webUser);
      prismaService.matrimonialProfile.findUnique.mockResolvedValue(null);

      const res = await authService.login({
        email: webUser.email,
        password: validPlainPassword,
        clientPlatform: "web",
      });

      expect(res.expiresIn).toBe("1d");
      expect(res.refreshToken).toBeUndefined();
      expect(jwtService.sign).toHaveBeenCalledTimes(1);
      expect(jwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({ sub: webUser.id, role: Role.USER }),
      );
    });

    it("MUST also issue 365d accessToken and 3650d refreshToken for ADMIN accounts on mobile app", async () => {
      const adminUser = {
        id: "admin-1",
        email: "admin@vankarsamaj.org",
        phone: "9876543213",
        passwordHash: storedHash,
        role: Role.ADMIN,
        status: Status.ACTIVE,
      };
      (usersService.findByEmail as jest.Mock).mockResolvedValue(adminUser);
      prismaService.matrimonialProfile.findUnique.mockResolvedValue(null);

      const res = await authService.login({
        email: adminUser.email,
        password: validPlainPassword,
        clientPlatform: "mobile",
      });

      expect(res.expiresIn).toBe("365d");
      expect(res.refreshToken).toBe("mocked.mobile.refresh.token");
      expect(jwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({ sub: adminUser.id, role: Role.ADMIN }),
        { expiresIn: "365d" },
      );
    });

    it("MUST renew 365d accessToken and rotate refreshToken via valid mobile_refresh token even without access token", async () => {
      const mobileUser = {
        id: "mobile-user-2",
        email: "mobile2@vankarsamaj.org",
        phone: "9876543214",
        passwordHash: storedHash,
        role: Role.USER,
        status: Status.ACTIVE,
      };
      (usersService.findByEmail as jest.Mock).mockResolvedValue(mobileUser);
      (usersService.findById as jest.Mock).mockResolvedValue(mobileUser);
      prismaService.matrimonialProfile.findUnique.mockResolvedValue({
        id: "prof-1",
        firstName: "Bhavik",
        lastName: "Patel",
        religion: "Hindu",
        isVerified: true,
        status: ProfileStatus.APPROVED,
      });

      // Capture the exact password fingerprint produced on login
      await authService.login({
        email: mobileUser.email,
        password: validPlainPassword,
        clientPlatform: "mobile",
      });
      const refreshPayload = (jwtService.sign as jest.Mock).mock.calls.find(
        ([p]) => p?.type === "mobile_refresh",
      )[0];

      (jwtService.verify as jest.Mock).mockReturnValueOnce(refreshPayload);

      const res = await authService.refreshMobileSession({
        refreshToken: "valid.refresh.token",
      });

      expect(res.expiresIn).toBe("365d");
      expect(res.accessToken).toBe("mocked.jwt.token");
      expect(res.refreshToken).toBe("mocked.mobile.refresh.token");
      expect(res.user.isVerified).toBe(true);
      expect(res.user.hasProfile).toBe(true);
    });

    it("MUST reject mobile_refresh token if user password was changed or account deactivated", async () => {
      const mobileUser = {
        id: "mobile-user-3",
        email: "mobile3@vankarsamaj.org",
        passwordHash: storedHash,
        role: Role.SUPER_ADMIN,
        status: Status.ACTIVE,
      };
      (usersService.findById as jest.Mock).mockResolvedValue(mobileUser);
      (jwtService.verify as jest.Mock).mockReturnValueOnce({
        sub: mobileUser.id,
        type: "mobile_refresh",
        pf: "stale_fingerprint",
      });

      await expect(
        authService.refreshMobileSession({ refreshToken: "revoked.refresh.token" }),
      ).rejects.toThrow(UnauthorizedException);

      // Inactive account rejection
      (usersService.findById as jest.Mock).mockResolvedValueOnce({
        ...mobileUser,
        status: Status.INACTIVE,
      });
      await expect(
        authService.refreshMobileSession(mobileUser.id),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});

