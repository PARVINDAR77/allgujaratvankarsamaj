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
var UsersService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.UsersService = void 0;
exports.normalizePhoneNumber = normalizePhoneNumber;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const client_1 = require("@prisma/client");
const uuid_1 = require("uuid");
const bcrypt = require("bcrypt");
const normalize_profile_helper_1 = require("../profiles/dto/normalize-profile.helper");
const profiles_service_1 = require("../profiles/profiles.service");
function normalizePhoneNumber(phone) {
    if (!phone || typeof phone !== "string") {
        return { isValid: false, variants: [] };
    }
    const trimmed = phone.trim();
    if (!trimmed) {
        return { isValid: false, variants: [] };
    }
    const digitsOnly = trimmed.replace(/\D/g, "");
    if (digitsOnly.length === 10) {
        return {
            isValid: true,
            canonical10: digitsOnly,
            variants: [digitsOnly, `+91${digitsOnly}`, `91${digitsOnly}`],
        };
    }
    if (digitsOnly.length === 12 && digitsOnly.startsWith("91")) {
        const tenDigit = digitsOnly.slice(2);
        return {
            isValid: true,
            canonical10: tenDigit,
            variants: [tenDigit, `+91${tenDigit}`, `91${tenDigit}`],
        };
    }
    return { isValid: false, variants: [] };
}
let UsersService = UsersService_1 = class UsersService {
    constructor(prisma) {
        this.prisma = prisma;
        this.logger = new common_1.Logger(UsersService_1.name);
    }
    async findByEmail(email) {
        if (!email)
            return null;
        const normalized = email.toLowerCase().trim();
        return await this.prisma.user.findUnique({
            where: { email: normalized },
        });
    }
    async findByPhone(phone) {
        const norm = normalizePhoneNumber(phone);
        if (!norm.isValid || norm.variants.length === 0) {
            return null;
        }
        const matches = await this.prisma.user.findMany({
            where: {
                phone: { in: norm.variants },
            },
            take: 2,
        });
        if (matches.length === 0) {
            return null;
        }
        if (matches.length > 1) {
            this.logger.error(`Ambiguous phone lookup detected for input: "${phone}". Multiple user records match variants: [${norm.variants.join(", ")}]. Failing safely.`);
            return null;
        }
        return matches[0];
    }
    async findById(id) {
        return await this.prisma.user.findUnique({
            where: { id },
        });
    }
    async findByIdWithProfile(id) {
        return await this.prisma.user.findUnique({
            where: { id },
            include: { profile: true },
        });
    }
    async createUser(data) {
        const normalizedEmail = data.email?.toLowerCase().trim() || `${(0, uuid_1.v4)()}@vankar.org`;
        const resolvedGender = (0, normalize_profile_helper_1.normalizeGender)(data.gender);
        try {
            const user = await this.prisma.user.create({
                data: {
                    email: normalizedEmail,
                    phone: data.phone,
                    name: data.name,
                    gender: resolvedGender,
                    passwordHash: data.passwordHash,
                    role: data.role || client_1.Role.USER,
                    status: data.status || client_1.Status.ACTIVE,
                    isEmailVerified: data.isEmailVerified ?? false,
                    isPhoneVerified: data.isPhoneVerified ?? false,
                },
            });
            return user;
        }
        catch (err) {
            if (err.code === "P2002") {
                throw new common_1.ConflictException("આ ઈમેઈલ અથવા મોબાઇલ નંબર પહેલેથી જ નોંધાયેલ છે (Email or mobile number is already registered)");
            }
            throw err;
        }
    }
    extractPhoneSearchTerms(raw) {
        const digitsOnly = raw.replace(/\D/g, "");
        if (digitsOnly.length < 4)
            return [];
        const terms = new Set([digitsOnly]);
        let ten = null;
        if (digitsOnly.length === 12 && digitsOnly.startsWith("91")) {
            ten = digitsOnly.slice(2);
        }
        else if (digitsOnly.length === 11 && digitsOnly.startsWith("0")) {
            ten = digitsOnly.slice(1);
        }
        else if (digitsOnly.length === 10) {
            ten = digitsOnly;
        }
        if (ten) {
            terms.add(ten);
            terms.add(`+91${ten}`);
            terms.add(`+91 ${ten}`);
            terms.add(`91${ten}`);
            terms.add(`${ten.slice(0, 5)} ${ten.slice(5)}`);
            terms.add(`${ten.slice(0, 5)}-${ten.slice(5)}`);
        }
        return Array.from(terms);
    }
    buildAdminUserSearchConditions(search) {
        if (!search || !search.trim())
            return [];
        const trimmed = search.trim();
        const isPhoneLikeQuery = /^[+\d\s\-().]+$/.test(trimmed) && trimmed.replace(/\D/g, "").length >= 4;
        if (isPhoneLikeQuery) {
            const phoneTerms = Array.from(new Set([trimmed, ...this.extractPhoneSearchTerms(trimmed)]));
            const orClauses = [];
            for (const pt of phoneTerms) {
                orClauses.push({ phone: { contains: pt } }, { id: { contains: pt } }, { email: { contains: pt } }, { name: { contains: pt } }, { profile: { is: { id: { contains: pt } } } }, { profile: { is: { contactEmail: { contains: pt } } } }, { profile: { is: { altPhone: { contains: pt } } } }, { profile: { is: { fatherContact: { contains: pt } } } }, { profile: { is: { guardianContact: { contains: pt } } } }, { profile: { is: { nativePlace: { contains: pt } } } });
            }
            return [{ OR: orClauses }];
        }
        const tokens = trimmed.split(/\s+/).filter(Boolean).slice(0, 6);
        return tokens.map((token) => {
            const phoneTerms = this.extractPhoneSearchTerms(token);
            const orClauses = [
                { id: { contains: token } },
                { name: { contains: token } },
                { email: { contains: token } },
                { phone: { contains: token } },
                { profile: { is: { id: { contains: token } } } },
                { profile: { is: { firstName: { contains: token } } } },
                { profile: { is: { lastName: { contains: token } } } },
                { profile: { is: { contactEmail: { contains: token } } } },
                { profile: { is: { altPhone: { contains: token } } } },
                { profile: { is: { fatherContact: { contains: token } } } },
                { profile: { is: { guardianContact: { contains: token } } } },
                { profile: { is: { fatherName: { contains: token } } } },
                { profile: { is: { city: { contains: token } } } },
                { profile: { is: { state: { contains: token } } } },
                { profile: { is: { nativePlace: { contains: token } } } },
                { profile: { is: { pargana: { is: { name: { contains: token } } } } } },
                { profile: { is: { pargana: { is: { gujaratiName: { contains: token } } } } } },
            ];
            for (const pt of phoneTerms) {
                if (pt !== token) {
                    orClauses.push({ phone: { contains: pt } }, { profile: { is: { altPhone: { contains: pt } } } }, { profile: { is: { fatherContact: { contains: pt } } } }, { profile: { is: { guardianContact: { contains: pt } } } });
                }
            }
            const upperToken = token.toUpperCase();
            if (Object.values(client_1.Role).includes(upperToken)) {
                orClauses.push({ role: upperToken });
            }
            return { OR: orClauses };
        });
    }
    buildAdminProfileSearchConditions(search) {
        if (!search || !search.trim())
            return [];
        const trimmed = search.trim();
        const isPhoneLikeQuery = /^[+\d\s\-().]+$/.test(trimmed) && trimmed.replace(/\D/g, "").length >= 4;
        if (isPhoneLikeQuery) {
            const phoneTerms = Array.from(new Set([trimmed, ...this.extractPhoneSearchTerms(trimmed)]));
            const orClauses = [];
            for (const pt of phoneTerms) {
                orClauses.push({ id: { contains: pt } }, { userId: { contains: pt } }, { contactEmail: { contains: pt } }, { altPhone: { contains: pt } }, { fatherContact: { contains: pt } }, { guardianContact: { contains: pt } }, { nativePlace: { contains: pt } }, { user: { is: { phone: { contains: pt } } } }, { user: { is: { email: { contains: pt } } } });
            }
            return [{ OR: orClauses }];
        }
        const tokens = trimmed.split(/\s+/).filter(Boolean).slice(0, 6);
        return tokens.map((token) => {
            const phoneTerms = this.extractPhoneSearchTerms(token);
            const orClauses = [
                { id: { contains: token } },
                { userId: { contains: token } },
                { firstName: { contains: token } },
                { lastName: { contains: token } },
                { city: { contains: token } },
                { state: { contains: token } },
                { nativePlace: { contains: token } },
                { education: { contains: token } },
                { occupation: { contains: token } },
                { organizationName: { contains: token } },
                { designation: { contains: token } },
                { fatherName: { contains: token } },
                { contactEmail: { contains: token } },
                { altPhone: { contains: token } },
                { fatherContact: { contains: token } },
                { guardianContact: { contains: token } },
                { pargana: { is: { name: { contains: token } } } },
                { pargana: { is: { gujaratiName: { contains: token } } } },
                { user: { is: { name: { contains: token } } } },
                { user: { is: { phone: { contains: token } } } },
                { user: { is: { email: { contains: token } } } },
            ];
            for (const pt of phoneTerms) {
                if (pt !== token) {
                    orClauses.push({ altPhone: { contains: pt } }, { fatherContact: { contains: pt } }, { guardianContact: { contains: pt } }, { user: { is: { phone: { contains: pt } } } });
                }
            }
            return { OR: orClauses };
        });
    }
    async getAllUsersForAdmin(page = 1, limit = 15, search, role, status) {
        const validPage = Math.max(1, Number(page) || 1);
        const validLimit = Math.max(1, Math.min(100, Number(limit) || 15));
        const skip = (validPage - 1) * validLimit;
        const where = {};
        if (status && status !== "ALL") {
            where.status = status;
        }
        if (role && role !== "ALL") {
            where.role = role;
        }
        const searchAnd = this.buildAdminUserSearchConditions(search);
        if (searchAnd.length > 0) {
            where.AND = searchAnd;
        }
        try {
            const [total, users] = await this.prisma.$transaction([
                this.prisma.user.count({ where }),
                this.prisma.user.findMany({
                    where,
                    skip,
                    take: validLimit,
                    orderBy: { createdAt: "desc" },
                    select: {
                        id: true,
                        name: true,
                        email: true,
                        phone: true,
                        status: true,
                        role: true,
                        permissions: true,
                        createdAt: true,
                        profile: {
                            select: {
                                id: true,
                                firstName: true,
                                lastName: true,
                                altPhone: true,
                                contactEmail: true,
                                city: true,
                                nativePlace: true,
                                pargana: { select: { name: true } },
                            },
                        },
                    },
                }),
            ]);
            const data = users.map((u) => ({
                id: u.id,
                name: u.name ||
                    (u.profile?.firstName
                        ? `${u.profile.firstName} ${u.profile.lastName || ""}`.trim()
                        : u.email || "Member"),
                email: u.email || u.profile?.contactEmail || "",
                phone: u.phone || u.profile?.altPhone || "",
                pargana: u.profile?.pargana?.name || u.profile?.nativePlace || u.profile?.city || "35 Pargana",
                status: u.status,
                role: u.role,
                permissions: u.permissions ? (typeof u.permissions === "string" ? JSON.parse(u.permissions) : u.permissions) : [],
                createdAt: u.createdAt,
            }));
            const totalPages = Math.ceil(total / validLimit) || 1;
            return {
                data,
                meta: {
                    page: validPage,
                    limit: validLimit,
                    total,
                    totalPages,
                    hasNextPage: validPage < totalPages,
                    hasPreviousPage: validPage > 1,
                },
            };
        }
        catch (err) {
            this.logger.warn(`Failed to query admin users with profiles (${err?.message || err}). Falling back to safe parameterized raw query.`);
            try {
                const sqlConditions = [];
                const sqlParams = [];
                if (status && status !== "ALL") {
                    sqlConditions.push("u.status = ?");
                    sqlParams.push(status);
                }
                if (role && role !== "ALL") {
                    sqlConditions.push("u.role = ?");
                    sqlParams.push(role);
                }
                if (search && search.trim().length > 0) {
                    const trimmed = search.trim();
                    const digits = trimmed.replace(/\D/g, "");
                    const isPhoneLike = /^[+\d\s\-().]+$/.test(trimmed) && digits.length >= 4;
                    const likeTerm = `%${isPhoneLike && digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : (isPhoneLike ? digits : trimmed)}%`;
                    sqlConditions.push("(u.id LIKE ? OR u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR mp.id LIKE ? OR mp.first_name LIKE ? OR mp.last_name LIKE ? OR mp.city LIKE ? OR mp.native_place LIKE ? OR mp.alt_phone LIKE ? OR mp.contact_email LIKE ?)");
                    for (let i = 0; i < 11; i++)
                        sqlParams.push(likeTerm);
                }
                const whereSql = sqlConditions.length > 0 ? `WHERE ${sqlConditions.join(" AND ")}` : "";
                const countRows = await this.prisma.$queryRawUnsafe(`SELECT COUNT(*) as cnt FROM users u LEFT JOIN matrimonial_profiles mp ON mp.user_id = u.id ${whereSql}`, ...sqlParams);
                const total = Number(countRows?.[0]?.cnt || 0);
                const rawUsers = await this.prisma.$queryRawUnsafe(`SELECT u.id, u.name, u.email, u.phone, u.status, u.role, u.created_at as createdAt,
                  mp.first_name as firstName, mp.last_name as lastName, mp.city, mp.native_place as nativePlace,
                  mp.alt_phone as altPhone, mp.contact_email as contactEmail
           FROM users u
           LEFT JOIN matrimonial_profiles mp ON mp.user_id = u.id
           ${whereSql}
           ORDER BY u.created_at DESC
           LIMIT ? OFFSET ?`, ...sqlParams, validLimit, skip);
                const data = (rawUsers || []).map((u) => ({
                    id: u.id,
                    name: u.name || (u.firstName ? `${u.firstName} ${u.lastName || ""}`.trim() : u.email || "Member"),
                    email: u.email || u.contactEmail || "",
                    phone: u.phone || u.altPhone || "",
                    pargana: u.nativePlace || u.city || "35 Pargana",
                    status: u.status,
                    role: u.role,
                    permissions: [],
                    createdAt: u.createdAt,
                }));
                const totalPages = Math.ceil(total / validLimit) || 1;
                return {
                    data,
                    meta: {
                        page: validPage,
                        limit: validLimit,
                        total,
                        totalPages,
                        hasNextPage: validPage < totalPages,
                        hasPreviousPage: validPage > 1,
                    },
                };
            }
            catch (rawErr) {
                this.logger.error("Raw user query fallback also failed", rawErr);
                throw rawErr;
            }
        }
    }
    async updateUserStatusAdmin(userId, adminId, status, ipAddress) {
        if (!Object.values(client_1.Status).includes(status)) {
            throw new common_1.BadRequestException("Invalid status");
        }
        const res = await this.prisma.$transaction(async (tx) => {
            const user = await tx.user.findUnique({
                where: { id: userId },
                include: { profile: true },
            });
            if (!user)
                throw new common_1.NotFoundException("User not found");
            const updatedUser = await tx.user.update({
                where: { id: userId },
                data: { status },
            });
            if (status === client_1.Status.INACTIVE) {
                await tx.matrimonialProfile.updateMany({
                    where: { userId },
                    data: {
                        status: client_1.ProfileStatus.SUSPENDED,
                        showInMatrimony: false,
                        isVerified: false,
                    },
                });
                const profileId = user.profile?.id;
                if (profileId) {
                    await tx.governmentEmployment.updateMany({
                        where: { profileId },
                        data: { isActive: false, isFeatured: false },
                    });
                }
            }
            else if (status === client_1.Status.ACTIVE) {
                const userProfile = await tx.matrimonialProfile.findUnique({ where: { userId } });
                const canShowInMatrimony = Boolean(userProfile && userProfile.maritalStatus !== client_1.MaritalStatus.MARRIED);
                await tx.matrimonialProfile.updateMany({
                    where: { userId },
                    data: {
                        status: client_1.ProfileStatus.APPROVED,
                        showInMatrimony: canShowInMatrimony,
                        isVerified: true,
                    },
                });
                const profileId = user.profile?.id;
                if (profileId) {
                    await tx.governmentEmployment.updateMany({
                        where: { profileId },
                        data: { isActive: true },
                    });
                }
            }
            await tx.adminAuditLog.create({
                data: {
                    adminId,
                    action: status === client_1.Status.INACTIVE ? "SUSPEND_USER_ACCOUNT" : "ACTIVATE_USER_ACCOUNT",
                    entityId: userId,
                    entityType: "User",
                    oldValue: JSON.stringify({ status: user.status }),
                    newValue: JSON.stringify({ status: updatedUser.status }),
                    ipAddress: ipAddress || null,
                },
            });
            return {
                id: updatedUser.id,
                status: updatedUser.status,
            };
        });
        profiles_service_1.ProfilesService.clearMemoryProfile(userId);
        return res;
    }
    async updateUserRoleAdmin(userId, adminId, role, ipAddress) {
        if (!Object.values(client_1.Role).includes(role)) {
            throw new common_1.BadRequestException("Invalid role");
        }
        return this.prisma.$transaction(async (tx) => {
            const user = await tx.user.findUnique({ where: { id: userId } });
            if (!user)
                throw new common_1.NotFoundException("User not found");
            const updatedUser = await tx.user.update({
                where: { id: userId },
                data: { role },
            });
            await tx.adminAuditLog.create({
                data: {
                    adminId,
                    action: "UPDATE_USER_ROLE",
                    entityId: userId,
                    entityType: "User",
                    oldValue: JSON.stringify({ role: user.role }),
                    newValue: JSON.stringify({ role: updatedUser.role }),
                    ipAddress: ipAddress || null,
                },
            });
            return {
                id: updatedUser.id,
                role: updatedUser.role,
            };
        });
    }
    async getAllProfilesForAdmin(page = 1, limit = 15, search, status, category) {
        const validPage = Math.max(1, Number(page) || 1);
        const validLimit = Math.max(1, Math.min(100, Number(limit) || 15));
        const skip = (validPage - 1) * validLimit;
        const where = {};
        const andConditions = [];
        if (status && status !== "ALL") {
            where.status = status;
        }
        if (category && category !== "ALL") {
            const catUpper = category.trim().toUpperCase();
            if (catUpper === "MALE" || catUpper === "FEMALE") {
                where.gender = catUpper;
            }
            else if (catUpper === "VERIFIED") {
                where.isVerified = true;
            }
            else if (catUpper === "FEATURED") {
                where.isFeatured = true;
            }
            else if (catUpper === "PENDING") {
                where.status = "PENDING";
            }
            else if (catUpper === "GOVERNMENT") {
                andConditions.push({
                    OR: [
                        { governmentEmployment: { isNot: null } },
                        { occupation: { contains: "Gov" } },
                        { occupation: { contains: "સરકારી" } },
                        { organizationName: { contains: "Gov" } },
                    ],
                });
            }
            else if (catUpper === "PRIVATE") {
                andConditions.push({
                    OR: [
                        { occupation: { contains: "Private" } },
                        { occupation: { contains: "ખાનગી" } },
                        { occupation: { contains: "IT" } },
                        { occupation: { contains: "Software" } },
                        { occupation: { contains: "Job" } },
                    ],
                });
            }
            else if (catUpper === "BUSINESS") {
                andConditions.push({
                    OR: [
                        { occupation: { contains: "Business" } },
                        { occupation: { contains: "Self" } },
                        { occupation: { contains: "વેપાર" } },
                        { occupation: { contains: "સ્વરોજગાર" } },
                        { businessIndustry: { not: null } },
                        { businessService: { not: null } },
                    ],
                });
            }
        }
        const profileSearchAnd = this.buildAdminProfileSearchConditions(search);
        if (profileSearchAnd.length > 0) {
            andConditions.push(...profileSearchAnd);
        }
        if (andConditions.length > 0) {
            where.AND = andConditions;
        }
        try {
            const [total, profiles] = await this.prisma.$transaction([
                this.prisma.matrimonialProfile.count({ where }),
                this.prisma.matrimonialProfile.findMany({
                    where,
                    skip,
                    take: validLimit,
                    orderBy: { createdAt: "desc" },
                    select: {
                        id: true,
                        userId: true,
                        firstName: true,
                        lastName: true,
                        dateOfBirth: true,
                        gender: true,
                        nativePlace: true,
                        city: true,
                        education: true,
                        occupation: true,
                        photoUrl: true,
                        photos: true,
                        status: true,
                        isVerified: true,
                        isFeatured: true,
                        createdAt: true,
                        user: {
                            select: {
                                email: true,
                                phone: true,
                            },
                        },
                        verificationRequests: {
                            orderBy: { createdAt: "desc" },
                            take: 1,
                            select: {
                                id: true,
                                documentType: true,
                                documentUrl: true,
                                documentBackUrl: true,
                                status: true,
                                createdAt: true,
                            },
                        },
                    },
                }),
            ]);
            const data = profiles.map((p) => {
                let parsedPhotos = [];
                if (p.photos) {
                    try {
                        parsedPhotos = JSON.parse(p.photos);
                    }
                    catch (_) {
                        parsedPhotos = [p.photos];
                    }
                }
                else if (p.photoUrl) {
                    parsedPhotos = [p.photoUrl];
                }
                return {
                    id: p.id,
                    userId: p.userId,
                    name: `${p.firstName} ${p.lastName || ""}`.trim(),
                    age: p.dateOfBirth
                        ? new Date().getFullYear() - new Date(p.dateOfBirth).getFullYear()
                        : 26,
                    gender: p.gender,
                    pargana: p.nativePlace || "35 Pargana",
                    city: p.city || "Ahmedabad",
                    education: p.education || "Graduate",
                    occupation: p.occupation || "Service",
                    photoUrl: p.photoUrl,
                    photos: parsedPhotos,
                    verification: p.verificationRequests && p.verificationRequests[0]
                        ? p.verificationRequests[0]
                        : null,
                    user: p.user,
                    status: p.status || "PENDING",
                    isVerified: p.isVerified,
                    isFeatured: p.isFeatured,
                    createdAt: p.createdAt,
                };
            });
            const totalPages = Math.ceil(total / validLimit) || 1;
            return {
                data,
                meta: {
                    page: validPage,
                    limit: validLimit,
                    total,
                    totalPages,
                    hasNextPage: validPage < totalPages,
                    hasPreviousPage: validPage > 1,
                },
            };
        }
        catch (err) {
            this.logger.error("Failed to query admin matrimonial profiles", err);
            return {
                data: [],
                meta: {
                    page: validPage,
                    limit: validLimit,
                    total: 0,
                    totalPages: 1,
                    hasNextPage: false,
                    hasPreviousPage: false,
                },
            };
        }
    }
    async updateProfileStatusAdmin(profileId, adminId, status, ipAddress) {
        const res = await this.prisma.$transaction(async (tx) => {
            const profile = await tx.matrimonialProfile.findUnique({
                where: { id: profileId },
            });
            if (!profile)
                throw new common_1.NotFoundException("Profile not found");
            let profileStatus;
            let isVerified = false;
            let showInMatrimony = false;
            let userStatus = client_1.Status.ACTIVE;
            if (status === "APPROVED" || status === "ACTIVE") {
                profileStatus = client_1.ProfileStatus.APPROVED;
                isVerified = true;
                showInMatrimony = profile.maritalStatus !== client_1.MaritalStatus.MARRIED && profile.marital_status !== "MARRIED";
                userStatus = client_1.Status.ACTIVE;
            }
            else if (status === "SUSPENDED" || status === "INACTIVE") {
                profileStatus = client_1.ProfileStatus.SUSPENDED;
                isVerified = false;
                showInMatrimony = false;
                userStatus = client_1.Status.INACTIVE;
            }
            else {
                profileStatus = client_1.ProfileStatus.REJECTED;
                isVerified = false;
                showInMatrimony = false;
                userStatus = client_1.Status.ACTIVE;
            }
            const updatedProfile = await tx.matrimonialProfile.update({
                where: { id: profileId },
                data: {
                    status: profileStatus,
                    isVerified,
                    showInMatrimony,
                },
            });
            if (profile.userId) {
                await tx.user.update({
                    where: { id: profile.userId },
                    data: { status: userStatus },
                });
            }
            await tx.verificationRequest.updateMany({
                where: { profileId, status: client_1.VerificationStatus.PENDING },
                data: {
                    status: isVerified ? client_1.VerificationStatus.VERIFIED : client_1.VerificationStatus.REJECTED,
                },
            });
            await tx.governmentEmployment.updateMany({
                where: { profileId },
                data: {
                    verificationStatus: isVerified ? "VERIFIED" : "REJECTED",
                    isActive: isVerified,
                },
            });
            await tx.adminAuditLog.create({
                data: {
                    adminId,
                    action: "UPDATE_PROFILE_STATUS",
                    entityId: profileId,
                    entityType: "MatrimonialProfile",
                    oldValue: JSON.stringify({ status: profile.status, isVerified: profile.isVerified }),
                    newValue: JSON.stringify({ status: updatedProfile.status, isVerified: updatedProfile.isVerified }),
                    ipAddress: ipAddress || null,
                },
            });
            return { id: profileId, status: updatedProfile.status, isVerified: updatedProfile.isVerified };
        });
        profiles_service_1.ProfilesService.clearMemoryProfile(profileId);
        return res;
    }
    async toggleProfileFeaturedAdmin(profileId, adminId, isFeatured, ipAddress) {
        return this.prisma.$transaction(async (tx) => {
            const profile = await tx.matrimonialProfile.findUnique({
                where: { id: profileId },
            });
            if (!profile)
                throw new common_1.NotFoundException("Profile not found");
            const updatedProfile = await tx.matrimonialProfile.update({
                where: { id: profileId },
                data: { isFeatured },
            });
            await tx.governmentEmployment.updateMany({
                where: { profileId },
                data: { isFeatured },
            });
            await tx.adminAuditLog.create({
                data: {
                    adminId,
                    action: "TOGGLE_PROFILE_FEATURED",
                    entityId: profileId,
                    entityType: "MatrimonialProfile",
                    oldValue: JSON.stringify({ isFeatured: profile.isFeatured }),
                    newValue: JSON.stringify({ isFeatured: updatedProfile.isFeatured }),
                    ipAddress: ipAddress || null,
                },
            });
            return { id: profileId, isFeatured: updatedProfile.isFeatured };
        });
    }
    async deleteUserAccount(userId, deletedByAdminId, ipAddress) {
        const res = await this.prisma.$transaction(async (tx) => {
            const user = await tx.user.findUnique({
                where: { id: userId },
                include: { profile: true },
            });
            if (!user) {
                throw new common_1.NotFoundException("વપરાશકર્તા મળ્યો નથી (User not found)");
            }
            if (deletedByAdminId && deletedByAdminId === userId) {
                throw new common_1.BadRequestException("એડમિન પોતાનું એકાઉન્ટ ડિલીટ કરી શકતા નથી (Super Admin cannot delete their own account)");
            }
            if (user.email === "admin@vankarsamaj.org" ||
                user.email === "admin@vankarsamaj.com") {
                throw new common_1.BadRequestException("રૂટ સિસ્ટમ એડમિન એકાઉન્ટ ડિલીટ કરી શકાતું નથી (Root System Administrator cannot be deleted)");
            }
            const profile = user.profile || (await tx.matrimonialProfile.findUnique({ where: { userId } }));
            const profileId = profile?.id;
            if (profileId) {
                await tx.verificationRequest.deleteMany({
                    where: { profileId },
                });
                const govtList = await tx.governmentEmployment.findMany({
                    where: { profileId },
                    select: { id: true },
                });
                const govtIds = govtList.map((g) => g.id);
                if (govtIds.length > 0) {
                    await tx.governmentEmploymentVerification.deleteMany({
                        where: { employmentId: { in: govtIds } },
                    });
                    await tx.governmentEmployment.deleteMany({
                        where: { id: { in: govtIds } },
                    });
                }
                await tx.matchInterest.deleteMany({
                    where: {
                        OR: [
                            { senderProfileId: profileId },
                            { receiverProfileId: profileId },
                        ],
                    },
                });
                await tx.shortlist.deleteMany({
                    where: { targetProfileId: profileId },
                });
                await tx.report.deleteMany({
                    where: { targetProfileId: profileId },
                });
                await tx.matrimonialProfile.deleteMany({
                    where: { id: profileId },
                });
            }
            await tx.shortlist.deleteMany({
                where: { userId },
            });
            await tx.userNotification.deleteMany({
                where: { userId },
            });
            const conversations = await tx.chatConversation.findMany({
                where: {
                    OR: [{ participant1Id: userId }, { participant2Id: userId }],
                },
                select: { id: true },
            });
            const convIds = conversations.map((c) => c.id);
            if (convIds.length > 0) {
                await tx.chatMessage.deleteMany({
                    where: { conversationId: { in: convIds } },
                });
                await tx.chatConversation.deleteMany({
                    where: { id: { in: convIds } },
                });
            }
            await tx.chatMessage.deleteMany({
                where: {
                    OR: [{ senderId: userId }, { receiverId: userId }],
                },
            });
            await tx.report.deleteMany({
                where: { reporterUserId: userId },
            });
            await tx.samajServicePerson.deleteMany({
                where: { userId },
            });
            await tx.advertisement.updateMany({
                where: { createdBy: userId },
                data: { createdBy: null },
            });
            if (deletedByAdminId) {
                await tx.adminAuditLog.create({
                    data: {
                        adminId: deletedByAdminId,
                        action: "DELETE_USER_ACCOUNT",
                        entityId: userId,
                        entityType: "User",
                        oldValue: JSON.stringify({
                            id: user.id,
                            email: user.email,
                            phone: user.phone,
                            name: user.name,
                            role: user.role,
                        }),
                        newValue: null,
                        ipAddress: ipAddress || null,
                    },
                });
            }
            await tx.user.delete({
                where: { id: userId },
            });
            return {
                success: true,
                message: "વપરાશકર્તા એકાઉન્ટ અને તમામ ડેટા કાયમ માટે કાઢી નાખવામાં આવ્યા છે (User account and all data deleted permanently)",
            };
        });
        profiles_service_1.ProfilesService.clearMemoryProfile(userId);
        return res;
    }
    async deleteProfileAdmin(profileIdOrUserId, adminId, ipAddress) {
        let resolvedUserId = null;
        let resolvedProfileId = null;
        const res = await this.prisma.$transaction(async (tx) => {
            let profile = await tx.matrimonialProfile.findUnique({
                where: { id: profileIdOrUserId },
            });
            if (!profile) {
                profile = await tx.matrimonialProfile.findUnique({
                    where: { userId: profileIdOrUserId },
                });
            }
            if (!profile) {
                throw new common_1.NotFoundException("પ્રોફાઇલ મળી નથી (Profile not found)");
            }
            const profileId = profile.id;
            const userId = profile.userId;
            resolvedProfileId = profileId;
            resolvedUserId = userId;
            await tx.verificationRequest.deleteMany({ where: { profileId } });
            const govtList = await tx.governmentEmployment.findMany({
                where: { profileId },
                select: { id: true },
            });
            const govtIds = govtList.map((g) => g.id);
            if (govtIds.length > 0) {
                await tx.governmentEmploymentVerification.deleteMany({
                    where: { employmentId: { in: govtIds } },
                });
                await tx.governmentEmployment.deleteMany({
                    where: { id: { in: govtIds } },
                });
            }
            await tx.matchInterest.deleteMany({
                where: {
                    OR: [
                        { senderProfileId: profileId },
                        { receiverProfileId: profileId },
                    ],
                },
            });
            await tx.shortlist.deleteMany({ where: { targetProfileId: profileId } });
            await tx.report.deleteMany({ where: { targetProfileId: profileId } });
            await tx.matrimonialProfile.deleteMany({ where: { id: profileId } });
            if (userId) {
                const userObj = await tx.user.findUnique({ where: { id: userId } });
                if (userObj &&
                    userObj.role !== client_1.Role.SUPER_ADMIN &&
                    userObj.role !== client_1.Role.ADMIN &&
                    userObj.email !== "admin@vankarsamaj.org" &&
                    userObj.email !== "admin@vankarsamaj.com") {
                    await tx.shortlist.deleteMany({ where: { userId } });
                    await tx.userNotification.deleteMany({ where: { userId } });
                    const conversations = await tx.chatConversation.findMany({
                        where: {
                            OR: [{ participant1Id: userId }, { participant2Id: userId }],
                        },
                        select: { id: true },
                    });
                    const convIds = conversations.map((c) => c.id);
                    if (convIds.length > 0) {
                        await tx.chatMessage.deleteMany({
                            where: { conversationId: { in: convIds } },
                        });
                        await tx.chatConversation.deleteMany({
                            where: { id: { in: convIds } },
                        });
                    }
                    await tx.chatMessage.deleteMany({
                        where: { OR: [{ senderId: userId }, { receiverId: userId }] },
                    });
                    await tx.report.deleteMany({ where: { reporterUserId: userId } });
                    await tx.samajServicePerson.deleteMany({ where: { userId } });
                    await tx.advertisement.updateMany({
                        where: { createdBy: userId },
                        data: { createdBy: null },
                    });
                    await tx.user.deleteMany({ where: { id: userId } });
                }
            }
            await tx.adminAuditLog.create({
                data: {
                    adminId,
                    action: "DELETE_PROFILE",
                    entityId: profileId,
                    entityType: "MatrimonialProfile",
                    oldValue: JSON.stringify({
                        id: profile.id,
                        userId: profile.userId,
                        name: `${profile.firstName} ${profile.lastName}`,
                    }),
                    newValue: null,
                    ipAddress: ipAddress || null,
                },
            });
            return {
                success: true,
                message: "મેટ્રિમોનિયલ પ્રોફાઇલ અને ઉમેદવાર એકાઉન્ટ સફળતાપૂર્વક કાઢી નાખવામાં આવ્યા છે (Matrimonial profile and candidate account deleted successfully)",
            };
        });
        if (resolvedProfileId) {
            profiles_service_1.ProfilesService.clearMemoryProfile(resolvedProfileId);
        }
        if (resolvedUserId) {
            profiles_service_1.ProfilesService.clearMemoryProfile(resolvedUserId);
        }
        return res;
    }
    async getSubAdmins() {
        try {
            const admins = await this.prisma.user.findMany({
                where: {
                    role: {
                        in: [client_1.Role.SUPER_ADMIN, client_1.Role.ADMIN, client_1.Role.VERIFICATION_ADMIN, client_1.Role.CONTENT_ADMIN],
                    },
                },
                orderBy: { createdAt: "desc" },
                select: {
                    id: true,
                    name: true,
                    email: true,
                    phone: true,
                    role: true,
                    permissions: true,
                    status: true,
                    createdAt: true,
                    updatedAt: true,
                },
            });
            return admins.map((admin) => {
                let parsedPermissions = [];
                try {
                    if (admin.permissions) {
                        parsedPermissions = typeof admin.permissions === "string" ? JSON.parse(admin.permissions) : admin.permissions;
                    }
                }
                catch (_) { }
                return {
                    ...admin,
                    permissions: parsedPermissions,
                };
            });
        }
        catch (err) {
            this.logger.warn(`Prisma findMany sub-admins failed (${err?.message || err}). Falling back to safe query.`);
            try {
                const rawAdmins = await this.prisma.$queryRawUnsafe(`
          SELECT id, name, email, phone, role, status, created_at as createdAt, updated_at as updatedAt
          FROM users
          WHERE role IN ('SUPER_ADMIN', 'ADMIN', 'VERIFICATION_ADMIN', 'CONTENT_ADMIN')
          ORDER BY created_at DESC;
        `);
                return (rawAdmins || []).map((admin) => ({
                    ...admin,
                    permissions: [],
                }));
            }
            catch (rawErr) {
                this.logger.error("Raw sub-admin query fallback failed", rawErr);
                throw rawErr;
            }
        }
    }
    async createSubAdmin(superAdminId, dto, ipAddress) {
        if (!dto.email || !dto.name || !dto.password) {
            throw new common_1.BadRequestException("નામ, ઇમેઇલ અને પાસવર્ડ જરૂરી છે (Name, Email, and Password are required)");
        }
        if (dto.password.trim().length < 6) {
            throw new common_1.BadRequestException("પાસવર્ડ ઓછામાં ઓછા 6 અક્ષરોનો હોવો જોઈએ (Password must be at least 6 characters)");
        }
        const email = dto.email.trim().toLowerCase();
        const cleanPhone = dto.phone && dto.phone.trim().length > 0 ? dto.phone.trim() : null;
        const existing = await this.prisma.user.findFirst({
            where: {
                OR: [
                    { email },
                    ...(cleanPhone ? [{ phone: cleanPhone }] : []),
                ],
            },
        });
        const targetRole = dto.role === client_1.Role.SUPER_ADMIN ? client_1.Role.SUPER_ADMIN : client_1.Role.ADMIN;
        const permissionsJson = JSON.stringify(dto.permissions || []);
        const passwordHash = await bcrypt.hash(dto.password.trim(), 10);
        if (existing) {
            if (existing.role === client_1.Role.ADMIN || existing.role === client_1.Role.SUPER_ADMIN) {
                throw new common_1.BadRequestException(`આ ઇમેઇલ (${email}) અથવા મોબાઇલ વાળો એડમિન એકાઉન્ટ પહેલેથી હાજર છે (An admin account with this email/phone already exists)`);
            }
            return this.prisma.$transaction(async (tx) => {
                const updatedAdmin = await tx.user.update({
                    where: { id: existing.id },
                    data: {
                        name: dto.name.trim(),
                        passwordHash,
                        role: targetRole,
                        permissions: permissionsJson,
                        status: client_1.Status.ACTIVE,
                        isEmailVerified: true,
                        isPhoneVerified: true,
                        ...(cleanPhone ? { phone: cleanPhone } : {}),
                    },
                    select: {
                        id: true,
                        name: true,
                        email: true,
                        phone: true,
                        role: true,
                        permissions: true,
                        status: true,
                        createdAt: true,
                    },
                });
                await tx.adminAuditLog.create({
                    data: {
                        adminId: superAdminId,
                        action: "PROMOTE_TO_SUB_ADMIN",
                        entityType: "USER",
                        entityId: updatedAdmin.id,
                        newValue: JSON.stringify({ name: dto.name, email, role: targetRole, permissions: dto.permissions }),
                        ipAddress: ipAddress || null,
                    },
                });
                return {
                    ...updatedAdmin,
                    permissions: dto.permissions || [],
                };
            });
        }
        return this.prisma.$transaction(async (tx) => {
            const newAdmin = await tx.user.create({
                data: {
                    name: dto.name.trim(),
                    email,
                    phone: cleanPhone,
                    passwordHash,
                    role: targetRole,
                    permissions: permissionsJson,
                    status: client_1.Status.ACTIVE,
                    isEmailVerified: true,
                    isPhoneVerified: true,
                },
                select: {
                    id: true,
                    name: true,
                    email: true,
                    phone: true,
                    role: true,
                    permissions: true,
                    status: true,
                    createdAt: true,
                },
            });
            await tx.adminAuditLog.create({
                data: {
                    adminId: superAdminId,
                    action: "CREATE_SUB_ADMIN",
                    entityType: "USER",
                    entityId: newAdmin.id,
                    newValue: JSON.stringify({ name: dto.name, email, role: targetRole, permissions: dto.permissions }),
                    ipAddress: ipAddress || null,
                },
            });
            return {
                ...newAdmin,
                permissions: dto.permissions || [],
            };
        });
    }
    async updateSubAdmin(superAdminId, id, dto, ipAddress) {
        const existing = await this.prisma.user.findUnique({
            where: { id },
        });
        if (!existing) {
            throw new common_1.NotFoundException("સબ-એડમિન એકાઉન્ટ મળ્યું નથી (Admin account not found)");
        }
        const updateData = {};
        if (dto.name !== undefined)
            updateData.name = dto.name.trim();
        if (dto.phone !== undefined)
            updateData.phone = dto.phone ? dto.phone.trim() : null;
        if (dto.status !== undefined)
            updateData.status = dto.status;
        if (dto.role !== undefined && dto.role in client_1.Role) {
            updateData.role = dto.role;
        }
        if (dto.permissions !== undefined) {
            updateData.permissions = JSON.stringify(dto.permissions);
        }
        if (dto.password && dto.password.trim().length >= 6) {
            updateData.passwordHash = await bcrypt.hash(dto.password.trim(), 10);
        }
        return this.prisma.$transaction(async (tx) => {
            const updated = await tx.user.update({
                where: { id },
                data: updateData,
                select: {
                    id: true,
                    name: true,
                    email: true,
                    phone: true,
                    role: true,
                    permissions: true,
                    status: true,
                    updatedAt: true,
                },
            });
            await tx.adminAuditLog.create({
                data: {
                    adminId: superAdminId,
                    action: "UPDATE_SUB_ADMIN",
                    entityType: "USER",
                    entityId: id,
                    oldValue: JSON.stringify({ name: existing.name, permissions: existing.permissions, status: existing.status }),
                    newValue: JSON.stringify(updateData),
                    ipAddress: ipAddress || null,
                },
            });
            let parsedPermissions = [];
            try {
                if (updated.permissions) {
                    parsedPermissions = typeof updated.permissions === "string" ? JSON.parse(updated.permissions) : updated.permissions;
                }
            }
            catch (_) { }
            return {
                ...updated,
                permissions: parsedPermissions,
            };
        });
    }
    async deleteSubAdmin(superAdminId, id, ipAddress) {
        if (superAdminId === id) {
            throw new common_1.BadRequestException("તમે તમારું પોતાનું સક્રિય એકાઉન્ટ ડિલીટ કરી શકતા નથી (You cannot delete your own active account)");
        }
        const existing = await this.prisma.user.findUnique({
            where: { id },
        });
        if (!existing) {
            throw new common_1.NotFoundException("એકાઉન્ટ મળ્યું નથી (Admin account not found)");
        }
        return this.prisma.$transaction(async (tx) => {
            await tx.userNotification.deleteMany({ where: { userId: id } }).catch(() => { });
            await tx.matrimonialProfile.deleteMany({ where: { userId: id } }).catch(() => { });
            await tx.user.delete({
                where: { id },
            });
            await tx.adminAuditLog.create({
                data: {
                    adminId: superAdminId,
                    action: "DELETE_SUB_ADMIN",
                    entityType: "USER",
                    entityId: id,
                    oldValue: JSON.stringify({ name: existing.name, email: existing.email, role: existing.role }),
                    ipAddress: ipAddress || null,
                },
            });
            return { success: true, message: "એકાઉન્ટ સફળતાપૂર્વક ડિલીટ કર્યું (Admin account deleted successfully)" };
        });
    }
};
exports.UsersService = UsersService;
exports.UsersService = UsersService = UsersService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], UsersService);
//# sourceMappingURL=users.service.js.map