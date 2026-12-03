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
exports.InterestsService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
let InterestsService = class InterestsService {
    constructor(prisma) {
        this.prisma = prisma;
        this.inFlightInterestLocks = new Set();
    }
    async getProfileIdForUser(userId) {
        const profile = await this.prisma.matrimonialProfile.findUnique({
            where: { userId },
        });
        if (!profile) {
            throw new common_1.BadRequestException("You must create a profile before sending connection requests");
        }
        return profile.id;
    }
    get profileInclude() {
        return {
            district: true,
            taluka: true,
            pargana: true,
            village: true,
            stateRef: true,
            user: {
                select: { phone: true, email: true },
            },
            governmentEmployment: {
                include: {
                    department: true,
                    designation: true,
                },
            },
        };
    }
    async getInterestStatus(userId, targetProfileId) {
        const myProfile = await this.prisma.matrimonialProfile.findUnique({
            where: { userId },
        });
        if (!myProfile) {
            return { status: "NONE" };
        }
        const myProfileId = myProfile.id;
        const targetProfile = await this.prisma.matrimonialProfile.findFirst({
            where: {
                OR: [{ id: targetProfileId }, { userId: targetProfileId }],
            },
        });
        if (!targetProfile) {
            return { status: "NONE" };
        }
        const resolvedTargetId = targetProfile.id;
        if (myProfileId === resolvedTargetId) {
            return { status: "SELF" };
        }
        const pairInterests = await this.prisma.matchInterest.findMany({
            where: {
                OR: [
                    { senderProfileId: myProfileId, receiverProfileId: resolvedTargetId },
                    { senderProfileId: resolvedTargetId, receiverProfileId: myProfileId },
                ],
            },
            orderBy: { createdAt: "desc" },
        });
        const accepted = pairInterests.find((i) => i.status === "ACCEPTED");
        if (accepted) {
            const p1 = myProfileId < resolvedTargetId ? myProfileId : resolvedTargetId;
            const p2 = myProfileId < resolvedTargetId ? resolvedTargetId : myProfileId;
            const conversation = await this.prisma.chatConversation.findUnique({
                where: { participant1Id_participant2Id: { participant1Id: p1, participant2Id: p2 } },
            });
            return {
                status: "ACCEPTED",
                interestId: accepted.id,
                conversationId: conversation?.id,
            };
        }
        const pending = pairInterests.find((i) => i.status === "PENDING");
        if (pending) {
            return {
                status: pending.senderProfileId === myProfileId ? "PENDING_SENT" : "PENDING_RECEIVED",
                interestId: pending.id,
            };
        }
        const declined = pairInterests.find((i) => i.status === "DECLINED");
        if (declined) {
            return {
                status: "DECLINED",
                interestId: declined.id,
            };
        }
        return { status: "NONE" };
    }
    async sendInterest(userId, dto) {
        const senderProfile = await this.prisma.matrimonialProfile.findUnique({
            where: { userId },
        });
        if (!senderProfile) {
            throw new common_1.BadRequestException("You must create a profile before sending connection requests");
        }
        const senderProfileId = senderProfile.id;
        const targetProfile = await this.prisma.matrimonialProfile.findFirst({
            where: {
                OR: [{ id: dto.targetProfileId }, { userId: dto.targetProfileId }],
            },
        });
        if (!targetProfile) {
            throw new common_1.BadRequestException("Target candidate profile not found");
        }
        const resolvedTargetId = targetProfile.id;
        if (senderProfileId === resolvedTargetId) {
            throw new common_1.BadRequestException("You cannot send a connection request to yourself");
        }
        const lockKey = [senderProfileId, resolvedTargetId].sort().join(":");
        if (this.inFlightInterestLocks.has(lockKey)) {
            throw new common_1.BadRequestException("કનેક્શન વિનંતી પ્રક્રિયામાં છે, કૃપા કરીને થોડી રાહ જુઓ (Connection request already in progress, please wait)");
        }
        this.inFlightInterestLocks.add(lockKey);
        try {
            const existingInterests = await this.prisma.matchInterest.findMany({
                where: {
                    OR: [
                        { senderProfileId, receiverProfileId: resolvedTargetId },
                        { senderProfileId: resolvedTargetId, receiverProfileId: senderProfileId },
                    ],
                },
                orderBy: { createdAt: "desc" },
            });
            const accepted = existingInterests.find((i) => i.status === "ACCEPTED");
            if (accepted) {
                return { message: "Already connected", status: "ACCEPTED", interest: accepted };
            }
            const pending = existingInterests.find((i) => i.status === "PENDING");
            if (pending) {
                if (pending.senderProfileId === senderProfileId) {
                    return { message: "Request already sent", status: "PENDING_SENT", interest: pending };
                }
                return this.acceptInterest(userId, pending.id);
            }
            const declined = existingInterests.find((i) => i.status === "DECLINED");
            const created = declined
                ? await this.prisma.matchInterest.update({
                    where: { id: declined.id },
                    data: {
                        senderProfileId,
                        receiverProfileId: resolvedTargetId,
                        status: "PENDING",
                        createdAt: new Date(),
                    },
                })
                : await this.prisma.matchInterest.create({
                    data: {
                        senderProfileId,
                        receiverProfileId: resolvedTargetId,
                        status: "PENDING",
                    },
                });
            try {
                if (targetProfile.userId) {
                    const senderName = `${senderProfile.firstName} ${senderProfile.lastName}`.trim();
                    await this.prisma.userNotification.create({
                        data: {
                            userId: targetProfile.userId,
                            title: "નવી કનેક્શન વિનંતી (New Connection Request)",
                            message: `${senderName} તરફથી તમને નવી કનેક્શન વિનંતી મળી છે. વિનંતી જુઓ અને સ્વીકારો.`,
                            type: "CONNECTION_REQUEST",
                            metadata: JSON.stringify({
                                senderProfileId,
                                senderName,
                                interestId: created.id,
                            }),
                        },
                    });
                }
            }
            catch (_) { }
            return { message: "Connection request sent successfully", status: "PENDING_SENT", interest: created };
        }
        finally {
            this.inFlightInterestLocks.delete(lockKey);
        }
    }
    async acceptInterest(userId, interestId) {
        const receiverProfile = await this.prisma.matrimonialProfile.findUnique({
            where: { userId },
        });
        if (!receiverProfile) {
            throw new common_1.BadRequestException("Profile not found");
        }
        const receiverProfileId = receiverProfile.id;
        const interest = await this.prisma.matchInterest.findUnique({
            where: { id: interestId },
        });
        if (!interest) {
            throw new common_1.NotFoundException("Interest not found");
        }
        if (interest.receiverProfileId !== receiverProfileId) {
            throw new common_1.BadRequestException("તમને મળેલી સંબંધ વિનંતીઓ જ તમે સ્વીકારી શકો છો (You can only accept connection requests sent directly to you)");
        }
        if (interest.status !== "PENDING") {
            throw new common_1.BadRequestException(`Cannot accept interest with status "${interest.status}"`);
        }
        const updated = await this.prisma.matchInterest.update({
            where: { id: interestId },
            data: { status: "ACCEPTED" },
        });
        const p1 = interest.senderProfileId < interest.receiverProfileId ? interest.senderProfileId : interest.receiverProfileId;
        const p2 = interest.senderProfileId < interest.receiverProfileId ? interest.receiverProfileId : interest.senderProfileId;
        let conversation = await this.prisma.chatConversation.findUnique({
            where: {
                participant1Id_participant2Id: {
                    participant1Id: p1,
                    participant2Id: p2,
                },
            },
        });
        if (!conversation) {
            conversation = await this.prisma.chatConversation.create({
                data: {
                    participant1Id: p1,
                    participant2Id: p2,
                },
            });
        }
        try {
            const otherProfileId = interest.senderProfileId === receiverProfileId
                ? interest.receiverProfileId
                : interest.senderProfileId;
            const otherProfile = await this.prisma.matrimonialProfile.findUnique({
                where: { id: otherProfileId },
            });
            if (otherProfile?.userId) {
                const myName = `${receiverProfile.firstName} ${receiverProfile.lastName}`.trim();
                await this.prisma.userNotification.create({
                    data: {
                        userId: otherProfile.userId,
                        title: "કનેક્શન વિનંતી સ્વીકારાઈ! (Connection Accepted)",
                        message: `${myName} એ તમારી કનેક્શન વિનંતી સ્વીકારી લીધી છે! હવે તમે એકબીજા સાથે મેસેજ કરી શકો છો.`,
                        type: "REQUEST_ACCEPTED",
                        metadata: JSON.stringify({
                            partnerProfileId: receiverProfileId,
                            partnerName: myName,
                            conversationId: conversation.id,
                        }),
                    },
                });
            }
        }
        catch (_) { }
        return {
            message: "Connection request accepted successfully",
            status: "ACCEPTED",
            interest: updated,
            conversationId: conversation.id,
        };
    }
    async declineInterest(userId, interestId) {
        const receiverProfileId = await this.getProfileIdForUser(userId);
        const interest = await this.prisma.matchInterest.findUnique({
            where: { id: interestId },
        });
        if (!interest) {
            throw new common_1.NotFoundException("Interest not found");
        }
        if (interest.receiverProfileId !== receiverProfileId) {
            throw new common_1.BadRequestException("You can only decline interests sent to you");
        }
        if (interest.status !== "PENDING") {
            throw new common_1.BadRequestException(`Cannot decline interest with status "${interest.status}"`);
        }
        return this.prisma.matchInterest.update({
            where: { id: interestId },
            data: { status: "DECLINED" },
        });
    }
    async cancelInterest(userId, interestId) {
        const senderProfileId = await this.getProfileIdForUser(userId);
        let interest = await this.prisma.matchInterest.findUnique({
            where: { id: interestId },
        });
        if (!interest) {
            interest = await this.prisma.matchInterest.findFirst({
                where: {
                    senderProfileId,
                    receiverProfileId: interestId,
                    status: "PENDING",
                },
            });
        }
        if (!interest) {
            throw new common_1.NotFoundException("Interest not found");
        }
        if (interest.senderProfileId !== senderProfileId) {
            throw new common_1.BadRequestException("You can only cancel interests sent by you");
        }
        if (interest.status !== "PENDING") {
            throw new common_1.BadRequestException(`Cannot cancel interest with status "${interest.status}"`);
        }
        await this.prisma.matchInterest.delete({
            where: { id: interest.id },
        });
        return {
            success: true,
            message: "Connection request cancelled successfully",
            status: "NONE",
        };
    }
    async disconnectInterest(userId, interestId) {
        const myProfileId = await this.getProfileIdForUser(userId);
        let interest = await this.prisma.matchInterest.findUnique({
            where: { id: interestId },
        });
        if (!interest) {
            interest = await this.prisma.matchInterest.findFirst({
                where: {
                    OR: [
                        { senderProfileId: myProfileId, receiverProfileId: interestId },
                        { senderProfileId: interestId, receiverProfileId: myProfileId },
                    ],
                },
                orderBy: { createdAt: "desc" },
            });
        }
        if (!interest) {
            throw new common_1.NotFoundException("Connection not found");
        }
        if (interest.senderProfileId !== myProfileId &&
            interest.receiverProfileId !== myProfileId) {
            throw new common_1.BadRequestException("You are not a participant in this connection");
        }
        const otherProfileId = interest.senderProfileId === myProfileId
            ? interest.receiverProfileId
            : interest.senderProfileId;
        await this.prisma.matchInterest.updateMany({
            where: {
                OR: [
                    { senderProfileId: myProfileId, receiverProfileId: otherProfileId },
                    { senderProfileId: otherProfileId, receiverProfileId: myProfileId },
                ],
            },
            data: { status: "DECLINED" },
        });
        return {
            success: true,
            message: "Connection removed successfully. Messaging has been stopped.",
            status: "DECLINED",
            interest: { ...interest, status: "DECLINED" },
        };
    }
    async getSentInterests(userId) {
        const myProfile = await this.prisma.matrimonialProfile.findUnique({ where: { userId } });
        if (!myProfile)
            return [];
        const interests = await this.prisma.matchInterest.findMany({
            where: {
                senderProfileId: myProfile.id,
                status: { in: ["PENDING", "ACCEPTED"] },
            },
            orderBy: { createdAt: "desc" },
        });
        const receiverIds = interests.map((i) => i.receiverProfileId);
        const profiles = await this.prisma.matrimonialProfile.findMany({
            where: { id: { in: receiverIds } },
            include: this.profileInclude,
        });
        const profileMap = new Map(profiles.map((p) => [p.id, p]));
        return interests.map((i) => {
            const p = profileMap.get(i.receiverProfileId);
            if (!p)
                return { ...i, receiverProfile: null };
            if (i.status === "ACCEPTED") {
                return { ...i, receiverProfile: p };
            }
            const { user: _, ...rest } = p;
            return {
                ...i,
                receiverProfile: {
                    ...rest,
                    contactPhone: null,
                    contactEmail: null,
                    altPhone: null,
                    fatherContact: null,
                    guardianContact: null,
                    addressLine: null,
                    pincode: null,
                },
            };
        });
    }
    async getReceivedInterests(userId) {
        const myProfile = await this.prisma.matrimonialProfile.findUnique({ where: { userId } });
        if (!myProfile)
            return [];
        const interests = await this.prisma.matchInterest.findMany({
            where: {
                receiverProfileId: myProfile.id,
                status: "PENDING",
            },
            orderBy: { createdAt: "desc" },
        });
        const senderIds = interests.map((i) => i.senderProfileId);
        const profiles = await this.prisma.matrimonialProfile.findMany({
            where: { id: { in: senderIds } },
            include: this.profileInclude,
        });
        const profileMap = new Map(profiles.map((p) => [p.id, p]));
        return interests.map((i) => {
            const p = profileMap.get(i.senderProfileId);
            if (!p)
                return { ...i, senderProfile: null };
            if (i.status === "ACCEPTED") {
                return { ...i, senderProfile: p };
            }
            const { user: _, ...rest } = p;
            return {
                ...i,
                senderProfile: {
                    ...rest,
                    contactPhone: null,
                    contactEmail: null,
                    altPhone: null,
                    fatherContact: null,
                    guardianContact: null,
                    addressLine: null,
                    pincode: null,
                },
            };
        });
    }
    async getMutualInterests(userId) {
        const myProfile = await this.prisma.matrimonialProfile.findUnique({ where: { userId } });
        if (!myProfile)
            return [];
        const interests = await this.prisma.matchInterest.findMany({
            where: {
                status: "ACCEPTED",
                OR: [
                    { senderProfileId: myProfile.id },
                    { receiverProfileId: myProfile.id },
                ],
            },
            orderBy: { createdAt: "desc" },
        });
        const seenPartnerIds = new Set();
        const uniqueInterests = interests.filter((i) => {
            const otherId = i.senderProfileId === myProfile.id ? i.receiverProfileId : i.senderProfileId;
            if (seenPartnerIds.has(otherId))
                return false;
            seenPartnerIds.add(otherId);
            return true;
        });
        const otherProfileIds = uniqueInterests.map((i) => i.senderProfileId === myProfile.id ? i.receiverProfileId : i.senderProfileId);
        const profiles = await this.prisma.matrimonialProfile.findMany({
            where: { id: { in: otherProfileIds } },
            include: this.profileInclude,
        });
        const profileMap = new Map(profiles.map((p) => [p.id, p]));
        const conversations = await this.prisma.chatConversation.findMany({
            where: {
                OR: [
                    { participant1Id: myProfile.id },
                    { participant2Id: myProfile.id },
                ],
            },
        });
        return uniqueInterests.map((i) => {
            const otherProfileId = i.senderProfileId === myProfile.id ? i.receiverProfileId : i.senderProfileId;
            const otherProfile = profileMap.get(otherProfileId) || null;
            const matchedConv = conversations.find((c) => otherProfile &&
                (c.participant1Id === otherProfile.id || c.participant2Id === otherProfile.id));
            return {
                ...i,
                otherProfile,
                conversationId: matchedConv?.id || null,
            };
        });
    }
};
exports.InterestsService = InterestsService;
exports.InterestsService = InterestsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], InterestsService);
//# sourceMappingURL=interests.service.js.map