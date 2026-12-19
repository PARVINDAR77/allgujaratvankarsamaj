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
Object.defineProperty(exports, "__esModule", { value: true });
exports.JwtStrategy = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const passport_1 = require("@nestjs/passport");
const passport_jwt_1 = require("passport-jwt");
const users_service_1 = require("../../users/users.service");
let JwtStrategy = class JwtStrategy extends (0, passport_1.PassportStrategy)(passport_jwt_1.Strategy) {
    constructor(configService, usersService) {
        super({
            jwtFromRequest: passport_jwt_1.ExtractJwt.fromExtractors([
                passport_jwt_1.ExtractJwt.fromAuthHeaderAsBearerToken(),
                (request) => {
                    return (request?.cookies?.["admin_token"] ||
                        request?.cookies?.["token"] ||
                        request?.cookies?.["accessToken"] ||
                        request?.cookies?.["jwt"] ||
                        null);
                },
            ]),
            ignoreExpiration: false,
            secretOrKey: configService.get("JWT_SECRET"),
        });
        this.configService = configService;
        this.usersService = usersService;
    }
    async validate(payload) {
        if (payload?.type === "mobile_refresh") {
            throw new common_1.UnauthorizedException("Invalid access token type");
        }
        const userWithProfile = await this.usersService.findByIdWithProfile(payload.sub);
        if (!userWithProfile || userWithProfile.status !== "ACTIVE") {
            throw new common_1.UnauthorizedException("Unauthorized access");
        }
        const { passwordHash: _, profile, ...result } = userWithProfile;
        const isStub = profile &&
            profile.firstName === "User" &&
            profile.lastName === "Member" &&
            !profile.religion &&
            !profile.education &&
            !profile.caste;
        const hasProfile = profile !== null && !isStub;
        const isVerified = hasProfile &&
            profile?.isVerified === true &&
            (profile?.status === "APPROVED" || profile?.status === "APPROVED");
        let parsedPermissions = [];
        try {
            if (result.permissions) {
                parsedPermissions = typeof result.permissions === "string"
                    ? JSON.parse(result.permissions)
                    : result.permissions;
            }
        }
        catch (_) { }
        return {
            ...result,
            permissions: parsedPermissions,
            hasProfile,
            isVerified,
            profileStatus: profile?.status ?? (hasProfile ? "PENDING" : "NOT_CREATED"),
            profileId: profile?.id ?? null,
        };
    }
};
exports.JwtStrategy = JwtStrategy;
exports.JwtStrategy = JwtStrategy = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService,
        users_service_1.UsersService])
], JwtStrategy);
//# sourceMappingURL=jwt.strategy.js.map