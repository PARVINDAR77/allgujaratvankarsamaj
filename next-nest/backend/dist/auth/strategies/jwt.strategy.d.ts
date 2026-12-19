import { ConfigService } from "@nestjs/config";
import { Strategy } from "passport-jwt";
import { UsersService } from "../../users/users.service";
export interface JwtPayload {
    sub: string;
    email?: string;
    role?: string;
    type?: string;
}
declare const JwtStrategy_base: new (...args: any[]) => Strategy;
export declare class JwtStrategy extends JwtStrategy_base {
    private readonly configService;
    private readonly usersService;
    constructor(configService: ConfigService, usersService: UsersService);
    validate(payload: JwtPayload): Promise<{
        permissions: string[];
        hasProfile: boolean;
        isVerified: boolean;
        profileStatus: string;
        profileId: string;
        status: import(".prisma/client").$Enums.Status;
        name: string | null;
        gender: import(".prisma/client").$Enums.Gender | null;
        id: string;
        isPhoneVerified: boolean;
        isEmailVerified: boolean;
        createdAt: Date;
        updatedAt: Date;
        email: string | null;
        phone: string | null;
        role: import(".prisma/client").$Enums.Role;
    }>;
}
export {};
