import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { User, Role, Status, Gender, ProfileStatus, VerificationStatus, MaritalStatus } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import * as bcrypt from "bcrypt";
import { normalizeGender } from "../profiles/dto/normalize-profile.helper";
import { ProfilesService } from "../profiles/profiles.service";

export function normalizePhoneNumber(phone?: string | null): {
  isValid: boolean;
  canonical10?: string;
  variants: string[];
} {
  if (!phone || typeof phone !== "string") {
    return { isValid: false, variants: [] };
  }
  const trimmed = phone.trim();
  if (!trimmed) {
    return { isValid: false, variants: [] };
  }
  // Remove all non-digit characters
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

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(private readonly prisma: PrismaService) {}

  async findByEmail(email?: string): Promise<User | null> {
    if (!email) return null;
    const normalized = email.toLowerCase().trim();
    return await this.prisma.user.findUnique({
      where: { email: normalized },
    });
  }

  async findByPhone(phone?: string): Promise<User | null> {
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
      this.logger.error(
        `Ambiguous phone lookup detected for input: "${phone}". Multiple user records match variants: [${norm.variants.join(", ")}]. Failing safely.`,
      );
      return null;
    }

    return matches[0];
  }

  async findById(id: string): Promise<User | null> {
    return await this.prisma.user.findUnique({
      where: { id },
    });
  }

  async findByIdWithProfile(id: string) {
    return await this.prisma.user.findUnique({
      where: { id },
      include: { profile: true },
    });
  }

  async createUser(data: {
    email?: string;
    phone?: string;
    name?: string;
    gender?: string;
    passwordHash: string;
    role?: Role;
    status?: Status;
    isEmailVerified?: boolean;
    isPhoneVerified?: boolean;
  }): Promise<User> {
    const normalizedEmail =
      data.email?.toLowerCase().trim() || `${uuidv4()}@vankar.org`;
    const resolvedGender = normalizeGender(data.gender);
    try {
      const user = await this.prisma.user.create({
        data: {
          email: normalizedEmail,
          phone: data.phone,
          name: data.name,
          gender: resolvedGender,
          passwordHash: data.passwordHash,
          role: data.role || Role.USER,
          status: data.status || Status.ACTIVE,
          isEmailVerified: data.isEmailVerified ?? false,
          isPhoneVerified: data.isPhoneVerified ?? false,
        },
      });
      return user;
    } catch (err: any) {
      if (err.code === "P2002") {
        throw new ConflictException(
          "આ ઈમેઈલ અથવા મોબાઇલ નંબર પહેલેથી જ નોંધાયેલ છે (Email or mobile number is already registered)",
        );
      }
      throw err;
    }
  }

  // --- Admin Endpoints ---

  private extractPhoneSearchTerms(raw: string): string[] {
    const digitsOnly = raw.replace(/\D/g, "");
    if (digitsOnly.length < 4) return [];
    const terms = new Set<string>([digitsOnly]);
    let ten: string | null = null;
    if (digitsOnly.length === 12 && digitsOnly.startsWith("91")) {
      ten = digitsOnly.slice(2);
    } else if (digitsOnly.length === 11 && digitsOnly.startsWith("0")) {
      ten = digitsOnly.slice(1);
    } else if (digitsOnly.length === 10) {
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

  private buildAdminUserSearchConditions(search?: string): any[] {
    if (!search || !search.trim()) return [];
    const trimmed = search.trim();
    const isPhoneLikeQuery =
      /^[+\d\s\-().]+$/.test(trimmed) && trimmed.replace(/\D/g, "").length >= 4;

    if (isPhoneLikeQuery) {
      const phoneTerms = Array.from(
        new Set([trimmed, ...this.extractPhoneSearchTerms(trimmed)]),
      );
      const orClauses: any[] = [];
      for (const pt of phoneTerms) {
        orClauses.push(
          { phone: { contains: pt } },
          { id: { contains: pt } },
          { email: { contains: pt } },
          { name: { contains: pt } },
          { profile: { is: { id: { contains: pt } } } },
          { profile: { is: { contactEmail: { contains: pt } } } },
          { profile: { is: { altPhone: { contains: pt } } } },
          { profile: { is: { fatherContact: { contains: pt } } } },
          { profile: { is: { guardianContact: { contains: pt } } } },
          { profile: { is: { nativePlace: { contains: pt } } } },
        );
      }
      return [{ OR: orClauses }];
    }

    const tokens = trimmed.split(/\s+/).filter(Boolean).slice(0, 6);
    return tokens.map((token) => {
      const phoneTerms = this.extractPhoneSearchTerms(token);
      const orClauses: any[] = [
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
          orClauses.push(
            { phone: { contains: pt } },
            { profile: { is: { altPhone: { contains: pt } } } },
            { profile: { is: { fatherContact: { contains: pt } } } },
            { profile: { is: { guardianContact: { contains: pt } } } },
          );
        }
      }
      const upperToken = token.toUpperCase();
      if (Object.values(Role).includes(upperToken as Role)) {
        orClauses.push({ role: upperToken as Role });
      }
      return { OR: orClauses };
    });
  }

  private buildAdminProfileSearchConditions(search?: string): any[] {
    if (!search || !search.trim()) return [];
    const trimmed = search.trim();
    const isPhoneLikeQuery =
      /^[+\d\s\-().]+$/.test(trimmed) && trimmed.replace(/\D/g, "").length >= 4;

    if (isPhoneLikeQuery) {
      const phoneTerms = Array.from(
        new Set([trimmed, ...this.extractPhoneSearchTerms(trimmed)]),
      );
      const orClauses: any[] = [];
      for (const pt of phoneTerms) {
        orClauses.push(
          { id: { contains: pt } },
          { userId: { contains: pt } },
          { contactEmail: { contains: pt } },
          { altPhone: { contains: pt } },
          { fatherContact: { contains: pt } },
          { guardianContact: { contains: pt } },
          { nativePlace: { contains: pt } },
          { user: { is: { phone: { contains: pt } } } },
          { user: { is: { email: { contains: pt } } } },
        );
      }
      return [{ OR: orClauses }];
    }

    const tokens = trimmed.split(/\s+/).filter(Boolean).slice(0, 6);
    return tokens.map((token) => {
      const phoneTerms = this.extractPhoneSearchTerms(token);
      const orClauses: any[] = [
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
          orClauses.push(
            { altPhone: { contains: pt } },
            { fatherContact: { contains: pt } },
            { guardianContact: { contains: pt } },
            { user: { is: { phone: { contains: pt } } } },
          );
        }
      }
      return { OR: orClauses };
    });
  }

  async getAllUsersForAdmin(
    page = 1,
    limit = 15,
    search?: string,
    role?: string,
    status?: string,
  ) {
    const validPage = Math.max(1, Number(page) || 1);
    const validLimit = Math.max(1, Math.min(100, Number(limit) || 15));
    const skip = (validPage - 1) * validLimit;

    const where: any = {};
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

      const data = users.map((u: any) => ({
        id: u.id,
        name:
          u.name ||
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
    } catch (err: any) {
      this.logger.warn(`Failed to query admin users with profiles (${err?.message || err}). Falling back to safe parameterized raw query.`);
      try {
        const sqlConditions: string[] = [];
        const sqlParams: any[] = [];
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
          sqlConditions.push(
            "(u.id LIKE ? OR u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR mp.id LIKE ? OR mp.first_name LIKE ? OR mp.last_name LIKE ? OR mp.city LIKE ? OR mp.native_place LIKE ? OR mp.alt_phone LIKE ? OR mp.contact_email LIKE ?)",
          );
          for (let i = 0; i < 11; i++) sqlParams.push(likeTerm);
        }
        const whereSql = sqlConditions.length > 0 ? `WHERE ${sqlConditions.join(" AND ")}` : "";
        const countRows = await this.prisma.$queryRawUnsafe<any[]>(
          `SELECT COUNT(*) as cnt FROM users u LEFT JOIN matrimonial_profiles mp ON mp.user_id = u.id ${whereSql}`,
          ...sqlParams,
        );
        const total = Number(countRows?.[0]?.cnt || 0);
        const rawUsers = await this.prisma.$queryRawUnsafe<any[]>(
          `SELECT u.id, u.name, u.email, u.phone, u.status, u.role, u.created_at as createdAt,
                  mp.first_name as firstName, mp.last_name as lastName, mp.city, mp.native_place as nativePlace,
                  mp.alt_phone as altPhone, mp.contact_email as contactEmail
           FROM users u
           LEFT JOIN matrimonial_profiles mp ON mp.user_id = u.id
           ${whereSql}
           ORDER BY u.created_at DESC
           LIMIT ? OFFSET ?`,
          ...sqlParams,
          validLimit,
          skip,
        );
        const data = (rawUsers || []).map((u: any) => ({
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
      } catch (rawErr: any) {
        this.logger.error("Raw user query fallback also failed", rawErr);
        throw rawErr;
      }
    }
  }

  async updateUserStatusAdmin(
    userId: string,
    adminId: string,
    status: Status,
    ipAddress?: string,
  ) {
    if (!Object.values(Status).includes(status)) {
      throw new BadRequestException("Invalid status");
    }

    const res = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        include: { profile: true },
      });
      if (!user) throw new NotFoundException("User not found");

      const updatedUser = await tx.user.update({
        where: { id: userId },
        data: { status },
      });

      // Synchronize matrimonial profile and government employment statuses with user status
      if (status === Status.INACTIVE) {
        // Suspend profile and remove from public listings
        await tx.matrimonialProfile.updateMany({
          where: { userId },
          data: {
            status: ProfileStatus.SUSPENDED,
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
      } else if (status === Status.ACTIVE) {
        // Activate profile and restore to matrimonial listings only if candidate is eligible (not MARRIED)
        const userProfile = await tx.matrimonialProfile.findUnique({ where: { userId } });
        const canShowInMatrimony = Boolean(userProfile && userProfile.maritalStatus !== MaritalStatus.MARRIED);
        await tx.matrimonialProfile.updateMany({
          where: { userId },
          data: {
            status: ProfileStatus.APPROVED,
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
          action: status === Status.INACTIVE ? "SUSPEND_USER_ACCOUNT" : "ACTIVATE_USER_ACCOUNT",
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

    ProfilesService.clearMemoryProfile(userId);
    return res;
  }

  async updateUserRoleAdmin(
    userId: string,
    adminId: string,
    role: Role,
    ipAddress?: string,
  ) {
    if (!Object.values(Role).includes(role)) {
      throw new BadRequestException("Invalid role");
    }

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) throw new NotFoundException("User not found");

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

  async getAllProfilesForAdmin(
    page = 1,
    limit = 15,
    search?: string,
    status?: string,
    category?: string,
  ) {
    const validPage = Math.max(1, Number(page) || 1);
    const validLimit = Math.max(1, Math.min(100, Number(limit) || 15));
    const skip = (validPage - 1) * validLimit;

    const where: any = {};
    const andConditions: any[] = [];
    if (status && status !== "ALL") {
      where.status = status;
    }
    if (category && category !== "ALL") {
      const catUpper = category.trim().toUpperCase();
      if (catUpper === "MALE" || catUpper === "FEMALE") {
        where.gender = catUpper;
      } else if (catUpper === "VERIFIED") {
        where.isVerified = true;
      } else if (catUpper === "FEATURED") {
        where.isFeatured = true;
      } else if (catUpper === "PENDING") {
        where.status = "PENDING";
      } else if (catUpper === "GOVERNMENT") {
        andConditions.push({
          OR: [
            { governmentEmployment: { isNot: null } },
            { occupation: { contains: "Gov" } },
            { occupation: { contains: "સરકારી" } },
            { organizationName: { contains: "Gov" } },
          ],
        });
      } else if (catUpper === "PRIVATE") {
        andConditions.push({
          OR: [
            { occupation: { contains: "Private" } },
            { occupation: { contains: "ખાનગી" } },
            { occupation: { contains: "IT" } },
            { occupation: { contains: "Software" } },
            { occupation: { contains: "Job" } },
          ],
        });
      } else if (catUpper === "BUSINESS") {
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
        let parsedPhotos: string[] = [];
        if (p.photos) {
          try {
            parsedPhotos = JSON.parse(p.photos);
          } catch (_) {
            parsedPhotos = [p.photos];
          }
        } else if (p.photoUrl) {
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
          verification:
            p.verificationRequests && p.verificationRequests[0]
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
    } catch (err) {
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

  async updateProfileStatusAdmin(
    profileId: string,
    adminId: string,
    status: string,
    ipAddress?: string,
  ) {
    const res = await this.prisma.$transaction(async (tx) => {
      const profile = await tx.matrimonialProfile.findUnique({
        where: { id: profileId },
      });
      if (!profile) throw new NotFoundException("Profile not found");

      let profileStatus: ProfileStatus;
      let isVerified = false;
      let showInMatrimony = false;
      let userStatus: Status = Status.ACTIVE;

      if (status === "APPROVED" || status === "ACTIVE") {
        profileStatus = ProfileStatus.APPROVED;
        isVerified = true;
        // Strictly exclude married individuals from matrimonial listings
        showInMatrimony = profile.maritalStatus !== MaritalStatus.MARRIED && (profile as any).marital_status !== "MARRIED";
        userStatus = Status.ACTIVE;
      } else if (status === "SUSPENDED" || status === "INACTIVE") {
        profileStatus = ProfileStatus.SUSPENDED;
        isVerified = false;
        showInMatrimony = false;
        userStatus = Status.INACTIVE;
      } else {
        profileStatus = ProfileStatus.REJECTED;
        isVerified = false;
        showInMatrimony = false;
        userStatus = Status.ACTIVE;
      }

      const updatedProfile = await tx.matrimonialProfile.update({
        where: { id: profileId },
        data: {
          status: profileStatus,
          isVerified,
          showInMatrimony,
        },
      });

      // Synchronize with User account status
      if (profile.userId) {
        await tx.user.update({
          where: { id: profile.userId },
          data: { status: userStatus },
        });
      }

      // Also update any pending verification requests for this profile
      await tx.verificationRequest.updateMany({
        where: { profileId, status: VerificationStatus.PENDING },
        data: {
          status: isVerified ? VerificationStatus.VERIFIED : VerificationStatus.REJECTED,
        },
      });

      // Also update any government employment status for this profile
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

    ProfilesService.clearMemoryProfile(profileId);
    return res;
  }

  async toggleProfileFeaturedAdmin(
    profileId: string,
    adminId: string,
    isFeatured: boolean,
    ipAddress?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.matrimonialProfile.findUnique({
        where: { id: profileId },
      });
      if (!profile) throw new NotFoundException("Profile not found");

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

  async deleteUserAccount(
    userId: string,
    deletedByAdminId?: string,
    ipAddress?: string,
  ): Promise<{ success: boolean; message: string }> {
    const res = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        include: { profile: true },
      });

      if (!user) {
        throw new NotFoundException("વપરાશકર્તા મળ્યો નથી (User not found)");
      }

      // Security check: Admin cannot delete their own account
      if (deletedByAdminId && deletedByAdminId === userId) {
        throw new BadRequestException(
          "એડમિન પોતાનું એકાઉન્ટ ડિલીટ કરી શકતા નથી (Super Admin cannot delete their own account)",
        );
      }

      // Security check: Protect root admin
      if (
        user.email === "admin@vankarsamaj.org" ||
        user.email === "admin@vankarsamaj.com"
      ) {
        throw new BadRequestException(
          "રૂટ સિસ્ટમ એડમિન એકાઉન્ટ ડિલીટ કરી શકાતું નથી (Root System Administrator cannot be deleted)",
        );
      }

      // Resolve profileId if exists
      const profile = user.profile || (await tx.matrimonialProfile.findUnique({ where: { userId } }));
      const profileId = profile?.id;

      if (profileId) {
        // 1. Delete verification requests
        await tx.verificationRequest.deleteMany({
          where: { profileId },
        });

        // 2. Delete government employment verifications & employments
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

        // 3. Delete match interests (both sent and received)
        await tx.matchInterest.deleteMany({
          where: {
            OR: [
              { senderProfileId: profileId },
              { receiverProfileId: profileId },
            ],
          },
        });

        // 4. Delete shortlists targeting this profile
        await tx.shortlist.deleteMany({
          where: { targetProfileId: profileId },
        });

        // 5. Delete reports targeting this profile
        await tx.report.deleteMany({
          where: { targetProfileId: profileId },
        });

        // 6. Delete matrimonial profile
        await tx.matrimonialProfile.deleteMany({
          where: { id: profileId },
        });
      }

      // 7. Delete user's own shortlists
      await tx.shortlist.deleteMany({
        where: { userId },
      });

      // 8. Delete user notifications
      await tx.userNotification.deleteMany({
        where: { userId },
      });

      // 9. Find all chat conversations involving this user
      const conversations = await tx.chatConversation.findMany({
        where: {
          OR: [{ participant1Id: userId }, { participant2Id: userId }],
        },
        select: { id: true },
      });
      const convIds = conversations.map((c) => c.id);

      // 10. Delete all messages inside these conversations first (to prevent foreign key restrict errors)
      if (convIds.length > 0) {
        await tx.chatMessage.deleteMany({
          where: { conversationId: { in: convIds } },
        });
        await tx.chatConversation.deleteMany({
          where: { id: { in: convIds } },
        });
      }

      // 11. Delete any remaining messages sent or received by this user
      await tx.chatMessage.deleteMany({
        where: {
          OR: [{ senderId: userId }, { receiverId: userId }],
        },
      });

      // 12. Delete reports created by user
      await tx.report.deleteMany({
        where: { reporterUserId: userId },
      });

      // 13. Delete samaj service persons registered by or linked to user
      await tx.samajServicePerson.deleteMany({
        where: { userId },
      });

      // 14. Unlink any advertisements created by user
      await tx.advertisement.updateMany({
        where: { createdBy: userId },
        data: { createdBy: null },
      });

      // 15. Audit log if deleted by admin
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

      // 16. Finally delete User record
      await tx.user.delete({
        where: { id: userId },
      });

      return {
        success: true,
        message:
          "વપરાશકર્તા એકાઉન્ટ અને તમામ ડેટા કાયમ માટે કાઢી નાખવામાં આવ્યા છે (User account and all data deleted permanently)",
      };
    });

    ProfilesService.clearMemoryProfile(userId);
    return res;
  }

  async deleteProfileAdmin(
    profileIdOrUserId: string,
    adminId: string,
    ipAddress?: string,
  ): Promise<{ success: boolean; message: string }> {
    let resolvedUserId: string | null = null;
    let resolvedProfileId: string | null = null;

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
        throw new NotFoundException("પ્રોફાઇલ મળી નથી (Profile not found)");
      }

      const profileId = profile.id;
      const userId = profile.userId;
      resolvedProfileId = profileId;
      resolvedUserId = userId;

      // 1. Delete verification requests
      await tx.verificationRequest.deleteMany({ where: { profileId } });

      // 2. Delete government employment & verifications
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

      // 3. Delete match interests
      await tx.matchInterest.deleteMany({
        where: {
          OR: [
            { senderProfileId: profileId },
            { receiverProfileId: profileId },
          ],
        },
      });

      // 4. Delete shortlists targeting this profile
      await tx.shortlist.deleteMany({ where: { targetProfileId: profileId } });

      // 5. Delete reports targeting this profile
      await tx.report.deleteMany({ where: { targetProfileId: profileId } });

      // 6. Delete profile
      await tx.matrimonialProfile.deleteMany({ where: { id: profileId } });

      // 7. Clean up associated user account if non-admin member
      if (userId) {
        const userObj = await tx.user.findUnique({ where: { id: userId } });
        if (
          userObj &&
          userObj.role !== Role.SUPER_ADMIN &&
          userObj.role !== Role.ADMIN &&
          userObj.email !== "admin@vankarsamaj.org" &&
          userObj.email !== "admin@vankarsamaj.com"
        ) {
          // Delete user's own shortlists
          await tx.shortlist.deleteMany({ where: { userId } });

          // Delete user notifications
          await tx.userNotification.deleteMany({ where: { userId } });

          // Delete chat conversations & messages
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

          // Delete reports created by user
          await tx.report.deleteMany({ where: { reporterUserId: userId } });

          // Delete samaj service persons registered by user
          await tx.samajServicePerson.deleteMany({ where: { userId } });

          // Unlink advertisements
          await tx.advertisement.updateMany({
            where: { createdBy: userId },
            data: { createdBy: null },
          });

          // Delete the user account
          await tx.user.deleteMany({ where: { id: userId } });
        }
      }

      // 8. Audit log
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
        message:
          "મેટ્રિમોનિયલ પ્રોફાઇલ અને ઉમેદવાર એકાઉન્ટ સફળતાપૂર્વક કાઢી નાખવામાં આવ્યા છે (Matrimonial profile and candidate account deleted successfully)",
      };
    });

    if (resolvedProfileId) {
      ProfilesService.clearMemoryProfile(resolvedProfileId);
    }
    if (resolvedUserId) {
      ProfilesService.clearMemoryProfile(resolvedUserId);
    }

    return res;
  }

  // =========================================================================
  // SUB-ADMIN & STAFF ACCESS CONTROL (SUPER_ADMIN ONLY)
  // =========================================================================

  async getSubAdmins() {
    try {
      const admins = await this.prisma.user.findMany({
        where: {
          role: {
            in: [Role.SUPER_ADMIN, Role.ADMIN, Role.VERIFICATION_ADMIN, Role.CONTENT_ADMIN],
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
        let parsedPermissions: string[] = [];
        try {
          if (admin.permissions) {
            parsedPermissions = typeof admin.permissions === "string" ? JSON.parse(admin.permissions) : admin.permissions;
          }
        } catch (_) {}
        return {
          ...admin,
          permissions: parsedPermissions,
        };
      });
    } catch (err: any) {
      this.logger.warn(`Prisma findMany sub-admins failed (${err?.message || err}). Falling back to safe query.`);
      try {
        const rawAdmins = await this.prisma.$queryRawUnsafe<any[]>(`
          SELECT id, name, email, phone, role, status, created_at as createdAt, updated_at as updatedAt
          FROM users
          WHERE role IN ('SUPER_ADMIN', 'ADMIN', 'VERIFICATION_ADMIN', 'CONTENT_ADMIN')
          ORDER BY created_at DESC;
        `);
        return (rawAdmins || []).map((admin: any) => ({
          ...admin,
          permissions: [],
        }));
      } catch (rawErr: any) {
        this.logger.error("Raw sub-admin query fallback failed", rawErr);
        throw rawErr;
      }
    }
  }

  async createSubAdmin(
    superAdminId: string,
    dto: {
      name: string;
      email: string;
      phone?: string;
      password: string;
      role?: Role;
      permissions: string[];
    },
    ipAddress?: string,
  ) {
    if (!dto.email || !dto.name || !dto.password) {
      throw new BadRequestException("નામ, ઇમેઇલ અને પાસવર્ડ જરૂરી છે (Name, Email, and Password are required)");
    }

    if (dto.password.trim().length < 6) {
      throw new BadRequestException("પાસવર્ડ ઓછામાં ઓછા 6 અક્ષરોનો હોવો જોઈએ (Password must be at least 6 characters)");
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

    const targetRole = dto.role === Role.SUPER_ADMIN ? Role.SUPER_ADMIN : Role.ADMIN;
    const permissionsJson = JSON.stringify(dto.permissions || []);
    const passwordHash = await bcrypt.hash(dto.password.trim(), 10);

    // If a user account already exists
    if (existing) {
      if (existing.role === Role.ADMIN || existing.role === Role.SUPER_ADMIN) {
        throw new BadRequestException(
          `આ ઇમેઇલ (${email}) અથવા મોબાઇલ વાળો એડમિન એકાઉન્ટ પહેલેથી હાજર છે (An admin account with this email/phone already exists)`
        );
      }

      // If user is a member (USER), promote them to staff / sub-admin seamlessly
      return this.prisma.$transaction(async (tx) => {
        const updatedAdmin = await tx.user.update({
          where: { id: existing.id },
          data: {
            name: dto.name.trim(),
            passwordHash,
            role: targetRole,
            permissions: permissionsJson,
            status: Status.ACTIVE,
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
          status: Status.ACTIVE,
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

  async updateSubAdmin(
    superAdminId: string,
    id: string,
    dto: {
      name?: string;
      phone?: string;
      password?: string;
      status?: Status;
      role?: Role;
      permissions?: string[];
    },
    ipAddress?: string,
  ) {
    const existing = await this.prisma.user.findUnique({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException("સબ-એડમિન એકાઉન્ટ મળ્યું નથી (Admin account not found)");
    }

    const updateData: any = {};
    if (dto.name !== undefined) updateData.name = dto.name.trim();
    if (dto.phone !== undefined) updateData.phone = dto.phone ? dto.phone.trim() : null;
    if (dto.status !== undefined) updateData.status = dto.status;
    if (dto.role !== undefined && dto.role in Role) {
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

      let parsedPermissions: string[] = [];
      try {
        if (updated.permissions) {
          parsedPermissions = typeof updated.permissions === "string" ? JSON.parse(updated.permissions) : updated.permissions;
        }
      } catch (_) {}

      return {
        ...updated,
        permissions: parsedPermissions,
      };
    });
  }

  async deleteSubAdmin(
    superAdminId: string,
    id: string,
    ipAddress?: string,
  ) {
    if (superAdminId === id) {
      throw new BadRequestException("તમે તમારું પોતાનું સક્રિય એકાઉન્ટ ડિલીટ કરી શકતા નથી (You cannot delete your own active account)");
    }

    const existing = await this.prisma.user.findUnique({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException("એકાઉન્ટ મળ્યું નથી (Admin account not found)");
    }

    return this.prisma.$transaction(async (tx) => {
      // Clean up dependent records safely before removing user
      await tx.userNotification.deleteMany({ where: { userId: id } }).catch(() => {});
      await tx.matrimonialProfile.deleteMany({ where: { userId: id } }).catch(() => {});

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
}
