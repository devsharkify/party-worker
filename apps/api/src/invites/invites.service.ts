import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from "@nestjs/common";
import { assignableRoles, DEFAULT_LANGUAGE, roleFitsUnit, SCORING, type Role } from "@pw/shared";
import { PrismaService } from "../prisma/prisma.service";
import { OrgService } from "../org/org.service";
import { ScoringService } from "../scoring/scoring.service";
import { APP_ENV, type Env } from "../config/env";
import type { AuthUser } from "../auth/auth.types";

/** Invite links live for two weeks from creation. */
const EXPIRY_DAYS = 14;

/** Leader roles that may create invites scoped to their own subtree. */
const LEADER_ROLES: Role[] = [
  "booth_leader",
  "mandal_leader",
  "constituency_leader",
  "district_leader",
];

export interface CreateInviteResult {
  token: string;
  url: string;
  orgUnitId: string;
  role: Role;
  expiresAt: Date | null;
}

export interface InviteStatus {
  valid: boolean;
  orgUnitName?: string;
  role?: Role;
  expired: boolean;
  accepted: boolean;
}

export interface AcceptInviteResult {
  ok: true;
  name: string;
}

@Injectable()
export class InvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly scoring: ScoringService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  private isGlobal(role: Role): boolean {
    return role === "hq_admin" || role === "state_admin";
  }

  /** Normalize a 10-digit or +91… mobile to canonical +91XXXXXXXXXX. */
  private normalizePhone(raw: string): string {
    const match = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(raw.replace(/[\s()-]/g, ""));
    if (!match) {
      throw new BadRequestException("A valid 10-digit phone number is required.");
    }
    return `+91${match[1]}`;
  }

  /** hq/state admins may invite anywhere; leaders only within their own subtree + assignable, fitting roles. */
  private async assertCanInvite(actor: AuthUser, orgUnitId: string, role: Role): Promise<void> {
    if (!this.isGlobal(actor.role)) {
      if (!LEADER_ROLES.includes(actor.role)) {
        throw new ForbiddenException("Only leaders can create invite links.");
      }
      const me = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
      const subtree = await this.org.getDescendantIds(me.orgUnitId);
      if (!subtree.includes(orgUnitId)) {
        throw new ForbiddenException("You can only invite into units within your own area.");
      }
    }
    if (!assignableRoles(actor.role).includes(role)) {
      throw new ForbiddenException(`You are not allowed to assign the ${role} role.`);
    }
  }

  async create(actor: AuthUser, orgUnitId: string, role: Role): Promise<CreateInviteResult> {
    await this.assertCanInvite(actor, orgUnitId, role);
    const unit = await this.prisma.orgUnit.findUniqueOrThrow({ where: { id: orgUnitId } });
    if (!roleFitsUnit(role, unit.type)) {
      throw new BadRequestException(`A ${role.replace(/_/g, " ")} cannot be placed in a ${unit.type}.`);
    }

    const token = randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + EXPIRY_DAYS * 24 * 3600_000);
    const invite = await this.prisma.inviteLink.create({
      data: { token, orgUnitId, role, createdById: actor.id, expiresAt },
    });

    return {
      token: invite.token,
      url: `${this.env.WEB_APP_URL}/join/${invite.token}`,
      orgUnitId: invite.orgUnitId,
      role: invite.role,
      expiresAt: invite.expiresAt,
    };
  }

  async status(token: string): Promise<InviteStatus> {
    const invite = await this.prisma.inviteLink.findUnique({ where: { token } });
    if (!invite) {
      return { valid: false, expired: false, accepted: false };
    }
    const accepted = invite.acceptedById != null;
    const expired = invite.expiresAt != null && invite.expiresAt.getTime() < Date.now();
    const valid = !accepted && !expired;
    const unit = await this.prisma.orgUnit.findUnique({ where: { id: invite.orgUnitId } });
    return {
      valid,
      orgUnitName: unit?.name,
      role: invite.role,
      expired,
      accepted,
    };
  }

  async accept(token: string, name: string, phone: string): Promise<AcceptInviteResult> {
    const invite = await this.prisma.inviteLink.findUnique({ where: { token } });
    if (!invite) throw new BadRequestException("This invite link is not valid.");
    if (invite.acceptedById != null) {
      throw new ConflictException("This invite link has already been used.");
    }
    if (invite.expiresAt != null && invite.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException("This invite link has expired.");
    }

    const normalizedPhone = this.normalizePhone(phone);
    const existing = await this.prisma.user.findUnique({ where: { phone: normalizedPhone } });
    if (existing) throw new ConflictException("That phone number is already registered.");

    const now = new Date();
    // One transaction: if somebody else used the link first, the new account is
    // rolled back, so a single-use link can never create two members.
    const newUser = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name,
          phone: normalizedPhone,
          role: invite.role,
          orgUnitId: invite.orgUnitId,
          recruitedById: invite.createdById,
          recruitedAt: now,
          preferredLanguage: DEFAULT_LANGUAGE,
          tier: "karyakarta",
        },
      });
      const claimed = await tx.inviteLink.updateMany({
        where: { id: invite.id, acceptedById: null },
        data: { acceptedById: created.id, acceptedAt: now },
      });
      if (claimed.count === 0) {
        throw new ConflictException("This invite link has already been used.");
      }
      return created;
    });

    // Only field leaders compete for points; HQ/state invite administratively.
    const inviter = await this.prisma.user.findUnique({
      where: { id: invite.createdById },
      select: { role: true },
    });
    if (inviter && LEADER_ROLES.includes(inviter.role as Role)) {
      await this.scoring.award(invite.createdById, "recruit_initial", SCORING.RECRUIT_INITIAL, {
        recruitedUserId: newUser.id,
        viaInvite: true,
      });
    }

    return { ok: true, name: newUser.name };
  }
}
