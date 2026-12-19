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
var AuthService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const jwt_1 = require("@nestjs/jwt");
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const client_1 = require("@prisma/client");
const prisma_service_1 = require("../prisma/prisma.service");
const users_service_1 = require("../users/users.service");
const otp_service_1 = require("../otp/otp.service");
let AuthService = AuthService_1 = class AuthService {
    constructor(usersService, jwtService, configService, prisma, otpService) {
        this.usersService = usersService;
        this.jwtService = jwtService;
        this.configService = configService;
        this.prisma = prisma;
        this.otpService = otpService;
        this.logger = new common_1.Logger(AuthService_1.name);
        this.loginAttempts = new Map();
        this.LOCKOUT_SCHEDULE = [
            { maxAttempts: 5, lockMinutes: 5 },
            { maxAttempts: 4, lockMinutes: 15 },
            { maxAttempts: 3, lockMinutes: 30 },
            { maxAttempts: 3, lockMinutes: 60 },
        ];
        this.LOCKOUT_DECAY_MS = 24 * 60 * 60 * 1000;
        const configuredPath = this.configService.get("LOGIN_LOCKOUT_STATE_FILE", "");
        if (configuredPath) {
            this.stateFilePath = configuredPath;
        }
        else if (process.env.NODE_ENV === "test") {
            this.stateFilePath = null;
        }
        else {
            this.stateFilePath = path.join(process.cwd(), ".runtime", "login_lockout_state.json");
        }
        this.loadLockoutState();
    }
    getStageRule(stage) {
        const idx = Math.min(Math.max(0, stage), this.LOCKOUT_SCHEDULE.length - 1);
        return this.LOCKOUT_SCHEDULE[idx];
    }
    isTrackableClientIp(ip) {
        if (!ip)
            return null;
        const cleaned = ip.replace(/^::ffff:/i, "").trim().toLowerCase();
        if (!cleaned)
            return null;
        if (cleaned === "127.0.0.1" ||
            cleaned === "::1" ||
            cleaned === "localhost" ||
            cleaned === "::") {
            return null;
        }
        return cleaned;
    }
    loadLockoutState() {
        if (!this.stateFilePath)
            return;
        try {
            if (!fs.existsSync(this.stateFilePath))
                return;
            const raw = fs.readFileSync(this.stateFilePath, "utf8");
            const parsed = JSON.parse(raw);
            const now = Date.now();
            if (parsed && typeof parsed === "object") {
                for (const [key, val] of Object.entries(parsed)) {
                    const rec = val;
                    if (!rec || typeof rec.lastAttemptAt !== "number")
                        continue;
                    const activeLock = rec.lockedUntil && rec.lockedUntil > now;
                    const withinDecay = now - rec.lastAttemptAt < this.LOCKOUT_DECAY_MS;
                    if (activeLock || withinDecay) {
                        this.loginAttempts.set(key, {
                            count: Number(rec.count) || 0,
                            stage: Number(rec.stage) || 0,
                            lockedUntil: rec.lockedUntil ? Number(rec.lockedUntil) : undefined,
                            lastAttemptAt: Number(rec.lastAttemptAt),
                        });
                    }
                }
            }
        }
        catch (err) {
            this.logger.warn(`Could not load login lockout state: ${err?.message || err}`);
        }
    }
    persistLockoutState() {
        if (!this.stateFilePath)
            return;
        try {
            const now = Date.now();
            const serializable = {};
            for (const [key, rec] of this.loginAttempts.entries()) {
                const activeLock = rec.lockedUntil && rec.lockedUntil > now;
                const withinDecay = now - rec.lastAttemptAt < this.LOCKOUT_DECAY_MS;
                if (activeLock || withinDecay) {
                    serializable[key] = rec;
                }
                else {
                    this.loginAttempts.delete(key);
                }
            }
            const dir = path.dirname(this.stateFilePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            const tmpFile = `${this.stateFilePath}.${process.pid}.${Date.now()}.tmp`;
            fs.writeFileSync(tmpFile, JSON.stringify(serializable), "utf8");
            fs.renameSync(tmpFile, this.stateFilePath);
        }
        catch (err) {
            this.logger.warn(`Could not persist login lockout state: ${err?.message || err}`);
        }
    }
    normalizeOrRefreshRecord(key, now) {
        const rec = this.loginAttempts.get(key);
        if (!rec)
            return undefined;
        if (rec.lockedUntil && now >= rec.lockedUntil) {
            rec.lockedUntil = undefined;
            if (now - rec.lastAttemptAt >= this.LOCKOUT_DECAY_MS) {
                this.loginAttempts.delete(key);
                return undefined;
            }
            this.loginAttempts.set(key, rec);
            return rec;
        }
        if (!rec.lockedUntil && now - rec.lastAttemptAt >= this.LOCKOUT_DECAY_MS) {
            this.loginAttempts.delete(key);
            return undefined;
        }
        return rec;
    }
    buildLockoutException(lockedUntil, stage, lockDurationMinutes, maxAttempts) {
        const now = Date.now();
        const remainingSeconds = Math.max(1, Math.ceil((lockedUntil - now) / 1000));
        const remainingMinutes = Math.max(1, Math.ceil(remainingSeconds / 60));
        return new common_1.HttpException({
            statusCode: common_1.HttpStatus.TOO_MANY_REQUESTS,
            error: "LOGIN_LOCKED",
            message: `વધુ પડતા ખોટા લોગિન પ્રયાસોના કારણે લોગિન ${lockDurationMinutes} મિનિટ માટે લોક થયેલ છે. કૃપા કરીને ${remainingMinutes} મિનિટ પછી ફરી પ્રયાસ કરો. (Login temporarily locked for ${lockDurationMinutes} minutes due to multiple failed attempts. Please try again in ${remainingMinutes} minute${remainingMinutes > 1 ? "s" : ""}.)`,
            lockedUntil: new Date(lockedUntil).toISOString(),
            remainingSeconds,
            remainingAttempts: 0,
            maxAttempts,
            lockoutStage: stage,
            lockoutDurationMinutes: lockDurationMinutes,
        }, common_1.HttpStatus.TOO_MANY_REQUESTS);
    }
    clearLockoutKeys(keys) {
        let changed = false;
        for (const key of keys) {
            if (key && this.loginAttempts.delete(key)) {
                changed = true;
            }
        }
        if (changed) {
            this.persistLockoutState();
        }
    }
    async register(dto) {
        let isEmailVerified = true;
        let isPhoneVerified = true;
        if (dto.registrationToken) {
            const isValid = await this.otpService.consumeRegistrationToken(dto.registrationToken, dto.phone || "", dto.email || "");
            if (!isValid) {
                throw new common_1.BadRequestException("અમાન્ય અથવા સમાપ્ત થયેલ ચકાસણી ટોકન. કૃપા કરીને ફરીથી ચકાસણી કરો (Invalid or expired verification token. Please verify again.)");
            }
        }
        let existingUnverifiedUser = null;
        if (dto.email) {
            const cleanEmail = dto.email.trim().toLowerCase();
            const existingByEmail = await this.usersService.findByEmail(cleanEmail);
            if (existingByEmail) {
                throw new common_1.ConflictException("આ ઈમેઈલ સરનામું પહેલેથી જ વપરાયેલ છે. ઉમેદવાર માત્ર એક જ વાર ઈમેઈલનો ઉપયોગ કરી શકે છે. (This email is already registered. Candidates can use their email only once.)");
            }
            const existingProfileEmail = await this.prisma.matrimonialProfile.findFirst({
                where: { contactEmail: cleanEmail },
            });
            if (existingProfileEmail) {
                throw new common_1.ConflictException("આ ઈમેઈલ અન્ય ઉમેદવાર દ્વારા પહેલેથી જ વપરાયેલ છે. ઉમેદવાર માત્ર એક જ વાર ઈમેઈલનો ઉપયોગ કરી શકે છે. (This email is already in use by another candidate. Candidates can use their email only once.)");
            }
        }
        if (dto.phone) {
            const cleanPhone = dto.phone.trim();
            const existingByPhone = await this.usersService.findByPhone(cleanPhone);
            if (existingByPhone) {
                throw new common_1.ConflictException("આ મોબાઇલ નંબર પહેલેથી જ નોંધાયેલ છે. (This mobile number is already registered.)");
            }
        }
        const saltRounds = 10;
        const passwordHash = await bcrypt.hash(dto.password, saltRounds);
        let user;
        if (existingUnverifiedUser) {
            user = await this.prisma.user.update({
                where: { id: existingUnverifiedUser.id },
                data: {
                    email: dto.email,
                    phone: dto.phone,
                    name: dto.name,
                    gender: dto.gender,
                    passwordHash,
                    isEmailVerified,
                    isPhoneVerified,
                },
            });
        }
        else {
            user = await this.usersService.createUser({
                email: dto.email,
                phone: dto.phone,
                name: dto.name,
                gender: dto.gender,
                passwordHash,
                isEmailVerified,
                isPhoneVerified,
            });
        }
        const { passwordHash: _, ...safeUser } = user;
        return {
            ...safeUser,
            isVerified: false,
            hasProfile: false,
            profileStatus: "NOT_CREATED",
        };
    }
    buildPasswordFingerprint(passwordHash) {
        return crypto
            .createHash("sha256")
            .update(passwordHash || "")
            .digest("hex")
            .slice(0, 16);
    }
    signMobileRefreshToken(user) {
        const refreshExpiresIn = this.configService.get("JWT_MOBILE_REFRESH_EXPIRES_IN", "3650d");
        return this.jwtService.sign({
            sub: user.id,
            type: "mobile_refresh",
            pf: this.buildPasswordFingerprint(user.passwordHash),
        }, { expiresIn: refreshExpiresIn });
    }
    async buildUserSessionData(user) {
        const profile = await this.prisma.matrimonialProfile.findUnique({
            where: { userId: user.id },
        });
        const isStub = profile &&
            profile.firstName === "User" &&
            profile.lastName === "Member" &&
            !profile.religion &&
            !profile.education &&
            !profile.caste;
        const hasProfile = profile !== null && !isStub;
        const isVerified = hasProfile &&
            profile?.isVerified === true &&
            profile?.status === client_1.ProfileStatus.APPROVED;
        let parsedPermissions = [];
        try {
            if (user.permissions) {
                parsedPermissions =
                    typeof user.permissions === "string"
                        ? JSON.parse(user.permissions)
                        : user.permissions;
            }
        }
        catch (_) { }
        const payload = {
            sub: user.id,
            email: user.email,
            role: user.role,
            permissions: parsedPermissions,
            isVerified,
            hasProfile,
        };
        const { passwordHash: _, ...safeUser } = user;
        return {
            payload,
            safeUser: {
                ...safeUser,
                permissions: parsedPermissions,
                isVerified,
                hasProfile,
                profileStatus: profile?.status ?? (hasProfile ? "PENDING" : "NOT_CREATED"),
            },
        };
    }
    async login(dto, clientIp) {
        const targetKey = (dto.phone || dto.email || "").trim().toLowerCase();
        const trackableIp = this.isTrackableClientIp(clientIp);
        const trackingKeys = [];
        if (targetKey)
            trackingKeys.push(`acct:${targetKey}`);
        if (trackableIp)
            trackingKeys.push(`ip:${trackableIp}`);
        const now = Date.now();
        let longestActiveLock = null;
        for (const key of trackingKeys) {
            const rec = this.normalizeOrRefreshRecord(key, now);
            if (rec?.lockedUntil && now < rec.lockedUntil) {
                const appliedRule = this.getStageRule(Math.max(0, rec.stage - 1));
                if (!longestActiveLock || rec.lockedUntil > longestActiveLock.lockedUntil) {
                    longestActiveLock = {
                        lockedUntil: rec.lockedUntil,
                        stage: rec.stage,
                        lockMinutes: appliedRule.lockMinutes,
                        maxAttempts: appliedRule.maxAttempts,
                    };
                }
            }
        }
        if (longestActiveLock) {
            throw this.buildLockoutException(longestActiveLock.lockedUntil, longestActiveLock.stage, longestActiveLock.lockMinutes, longestActiveLock.maxAttempts);
        }
        const recordFailedAttemptAndThrow = () => {
            const failNow = Date.now();
            let triggeredLock = null;
            let strictestRemaining = null;
            for (const key of trackingKeys) {
                const existing = this.normalizeOrRefreshRecord(key, failNow);
                const rec = existing
                    ? { ...existing }
                    : { count: 0, stage: 0, lastAttemptAt: failNow };
                const rule = this.getStageRule(rec.stage);
                rec.count += 1;
                rec.lastAttemptAt = failNow;
                if (rec.count >= rule.maxAttempts) {
                    const lockedUntil = failNow + rule.lockMinutes * 60 * 1000;
                    const nextStage = Math.min(rec.stage + 1, this.LOCKOUT_SCHEDULE.length);
                    rec.lockedUntil = lockedUntil;
                    rec.stage = nextStage;
                    rec.count = 0;
                    this.loginAttempts.set(key, rec);
                    if (!triggeredLock || lockedUntil > triggeredLock.lockedUntil) {
                        triggeredLock = {
                            lockedUntil,
                            stage: nextStage,
                            lockMinutes: rule.lockMinutes,
                            maxAttempts: rule.maxAttempts,
                        };
                    }
                }
                else {
                    this.loginAttempts.set(key, rec);
                    const remaining = Math.max(1, rule.maxAttempts - rec.count);
                    if (!strictestRemaining || remaining < strictestRemaining.remainingAttempts) {
                        strictestRemaining = {
                            remainingAttempts: remaining,
                            maxAttempts: rule.maxAttempts,
                            stage: rec.stage,
                            nextLockMinutes: rule.lockMinutes,
                        };
                    }
                }
            }
            if (trackingKeys.length > 0) {
                this.persistLockoutState();
            }
            if (triggeredLock) {
                throw this.buildLockoutException(triggeredLock.lockedUntil, triggeredLock.stage, triggeredLock.lockMinutes, triggeredLock.maxAttempts);
            }
            if (strictestRemaining) {
                const rem = strictestRemaining.remainingAttempts;
                const lockMins = strictestRemaining.nextLockMinutes;
                throw new common_1.UnauthorizedException({
                    statusCode: common_1.HttpStatus.UNAUTHORIZED,
                    error: "UNAUTHORIZED",
                    message: `અમાન્ય ઓળખપત્ર. ${rem} પ્રયાસ બાકી છે (${lockMins} મિનિટ લોક પહેલાં) (Invalid email/phone or password. ${rem} attempt${rem > 1 ? "s" : ""} remaining before ${lockMins}-minute lock.)`,
                    remainingAttempts: rem,
                    maxAttempts: strictestRemaining.maxAttempts,
                    lockoutStage: strictestRemaining.stage,
                    nextLockoutMinutes: lockMins,
                });
            }
            throw new common_1.UnauthorizedException("અમાન્ય ઓળખપત્ર (Invalid email/phone or password)");
        };
        let user = dto.phone
            ? await this.usersService.findByPhone(dto.phone)
            : null;
        if (!user && dto.email) {
            user = await this.usersService.findByEmail(dto.email);
        }
        if (!user) {
            recordFailedAttemptAndThrow();
        }
        const isPasswordValid = await bcrypt.compare(dto.password, user.passwordHash);
        if (!isPasswordValid) {
            recordFailedAttemptAndThrow();
        }
        if (user.status !== "ACTIVE") {
            throw new common_1.UnauthorizedException("આ એકાઉન્ટ નિષ્ક્રિય છે (Account is deactivated)");
        }
        const keysToReset = [...trackingKeys];
        if (user.email)
            keysToReset.push(`acct:${user.email.trim().toLowerCase()}`);
        if (user.phone)
            keysToReset.push(`acct:${user.phone.trim().toLowerCase()}`);
        this.clearLockoutKeys(keysToReset);
        const { payload, safeUser } = await this.buildUserSessionData(user);
        const isMobileSession = dto.clientPlatform === "mobile";
        const expiresIn = isMobileSession
            ? this.configService.get("JWT_MOBILE_EXPIRES_IN", "365d")
            : this.configService.get("JWT_EXPIRES_IN", "1d");
        const accessToken = isMobileSession
            ? this.jwtService.sign(payload, { expiresIn })
            : this.jwtService.sign(payload);
        const refreshToken = isMobileSession
            ? this.signMobileRefreshToken(user)
            : undefined;
        return {
            accessToken,
            ...(refreshToken ? { refreshToken } : {}),
            user: safeUser,
            tokenType: "Bearer",
            expiresIn,
        };
    }
    async refreshMobileSession(input) {
        const params = typeof input === "string" ? { userId: input } : (input || {});
        let resolvedUserId = params.userId;
        let verifiedRefreshPf = null;
        if (params.refreshToken && params.refreshToken.trim().length > 0) {
            let decoded;
            try {
                decoded = this.jwtService.verify(params.refreshToken.trim());
            }
            catch {
                throw new common_1.UnauthorizedException("Invalid or expired mobile refresh token");
            }
            if (!decoded || decoded.type !== "mobile_refresh" || !decoded.sub) {
                throw new common_1.UnauthorizedException("Invalid mobile refresh token type");
            }
            resolvedUserId = String(decoded.sub);
            verifiedRefreshPf = typeof decoded.pf === "string" ? decoded.pf : "";
        }
        else if (!resolvedUserId && params.bearerToken && params.bearerToken.trim().length > 0) {
            let decoded;
            try {
                decoded = this.jwtService.verify(params.bearerToken.trim());
            }
            catch {
                throw new common_1.UnauthorizedException("Invalid or expired mobile access token");
            }
            if (!decoded || decoded.type === "mobile_refresh" || !decoded.sub) {
                throw new common_1.UnauthorizedException("Invalid mobile access token");
            }
            resolvedUserId = String(decoded.sub);
        }
        if (!resolvedUserId) {
            throw new common_1.UnauthorizedException("Missing mobile session credentials");
        }
        const user = await this.usersService.findById(resolvedUserId);
        if (!user) {
            throw new common_1.UnauthorizedException("User not found");
        }
        if (user.status !== client_1.Status.ACTIVE) {
            throw new common_1.UnauthorizedException("Your account is not active.");
        }
        if (verifiedRefreshPf !== null &&
            verifiedRefreshPf !== this.buildPasswordFingerprint(user.passwordHash)) {
            throw new common_1.UnauthorizedException("Mobile session revoked because password was changed. Please sign in again.");
        }
        const { payload, safeUser } = await this.buildUserSessionData(user);
        const expiresIn = this.configService.get("JWT_MOBILE_EXPIRES_IN", "365d");
        const accessToken = this.jwtService.sign(payload, { expiresIn });
        const refreshToken = this.signMobileRefreshToken(user);
        return {
            accessToken,
            refreshToken,
            user: safeUser,
            tokenType: "Bearer",
            expiresIn,
        };
    }
    async getMe(userId) {
        const user = await this.usersService.findById(userId);
        if (!user) {
            throw new common_1.UnauthorizedException("User not found");
        }
        const profile = await this.prisma.matrimonialProfile.findUnique({
            where: { userId: user.id },
        });
        const isStub = profile &&
            profile.firstName === "User" &&
            profile.lastName === "Member" &&
            !profile.religion &&
            !profile.education &&
            !profile.caste;
        const hasProfile = profile !== null && !isStub;
        const isVerified = hasProfile &&
            profile?.isVerified === true &&
            profile?.status === client_1.ProfileStatus.APPROVED;
        let parsedPermissions = [];
        try {
            if (user.permissions) {
                parsedPermissions = typeof user.permissions === "string"
                    ? JSON.parse(user.permissions)
                    : user.permissions;
            }
        }
        catch (_) { }
        const { passwordHash: _, ...safeUser } = user;
        return {
            ...safeUser,
            permissions: parsedPermissions,
            isVerified,
            hasProfile,
            profileStatus: profile?.status ?? (hasProfile ? "PENDING" : "NOT_CREATED"),
            profileId: profile?.id ?? null,
        };
    }
    async forgotPassword(dto, ipAddress) {
        return this.otpService.sendForgotPasswordOtp({ identifier: dto.identifier }, ipAddress);
    }
    async verifyResetCode(dto) {
        return this.otpService.verifyResetOtp({
            identifier: dto.identifier,
            code: dto.code,
        });
    }
    async resetPassword(dto) {
        if (!dto.newPassword || dto.newPassword.length < 6) {
            throw new common_1.BadRequestException("પાસવર્ડ ઓછામાં ઓછા 6 અક્ષરોનો હોવો જોઈએ (Password must be at least 6 characters)");
        }
        const rawIdentifier = dto.identifier.trim();
        let user = await this.usersService.findByPhone(rawIdentifier);
        if (!user) {
            user = await this.usersService.findByEmail(rawIdentifier.toLowerCase());
        }
        if (!user) {
            throw new common_1.NotFoundException("આ ઈમેઈલ અથવા મોબાઇલ નંબર સાથે કોઈ એકાઉન્ટ મળ્યું નથી (No account found with this email or mobile number)");
        }
        const isTokenConsumed = await this.otpService.consumeResetToken(rawIdentifier, dto.code);
        if (!isTokenConsumed) {
            const verifyRes = await this.otpService.verifyResetOtp({
                identifier: rawIdentifier,
                code: dto.code,
            });
            if (!verifyRes?.success) {
                throw new common_1.BadRequestException("અમાન્ય અથવા સમાપ્ત થયેલ ચકાસણી કોડ (Invalid or expired verification code)");
            }
            await this.otpService.consumeResetToken(rawIdentifier, verifyRes.resetToken);
        }
        const saltRounds = 10;
        const passwordHash = await bcrypt.hash(dto.newPassword, saltRounds);
        await this.prisma.user.update({
            where: { id: user.id },
            data: { passwordHash },
        });
        const resetKeys = [`acct:${rawIdentifier.toLowerCase()}`];
        if (user.email)
            resetKeys.push(`acct:${user.email.trim().toLowerCase()}`);
        if (user.phone)
            resetKeys.push(`acct:${user.phone.trim().toLowerCase()}`);
        this.clearLockoutKeys(resetKeys);
        return {
            success: true,
            message: "તમારો પાસવર્ડ સફળતાપૂર્વક બદલાઈ ગયો છે. હવે તમે નવા પાસવર્ડથી લોગિન કરી શકો છો (Password has been reset successfully. You can now login.)",
        };
    }
    async updatePassword(userId, dto) {
        const user = await this.prisma.user.findUnique({
            where: { id: userId },
        });
        if (!user) {
            throw new common_1.NotFoundException("વપરાશકર્તા મળ્યા નથી (User not found)");
        }
        const isCurrentValid = await bcrypt.compare(dto.currentPassword, user.passwordHash);
        if (!isCurrentValid) {
            throw new common_1.BadRequestException("હાલનો પાસવર્ડ ખોટો છે (Current password is incorrect)");
        }
        if (dto.newPassword.length < 6) {
            throw new common_1.BadRequestException("નવો પાસવર્ડ ઓછામાં ઓછા 6 અક્ષરોનો હોવો જોઈએ (New password must be at least 6 characters)");
        }
        const saltRounds = 10;
        const passwordHash = await bcrypt.hash(dto.newPassword, saltRounds);
        await this.prisma.user.update({
            where: { id: userId },
            data: { passwordHash },
        });
        return {
            success: true,
            message: "પાસવર્ડ સફળતાપૂર્વક અપડેટ થયો છે (Password has been updated successfully)",
        };
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = AuthService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [users_service_1.UsersService,
        jwt_1.JwtService,
        config_1.ConfigService,
        prisma_service_1.PrismaService,
        otp_service_1.OtpService])
], AuthService);
//# sourceMappingURL=auth.service.js.map