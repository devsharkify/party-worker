import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
} from "@nestjs/common";
import {
  adminAssignableRoles, assignableRoles,
  childTypeOf,
  LEADER_ROLES,
  ORG_TYPE_LABEL,
  roleFitsUnit,
  SCORING,
  type ImportMemberRow,
  type ImportMembersResult,
  type ImportRowResult,
  type CreateOrgUnitDto,
  type OnboardMemberDto,
  type OnboardResult,
  type OrgMemberRow,
  type OrgUnitNode,
  type OrgUnitType,
  type Role,
  DEFAULT_LANGUAGE,
} from "@pw/shared";
import { REAL_MEMBER } from "../users/account-deletion.service";
import { PrismaService } from "../prisma/prisma.service";
import { OrgService } from "../org/org.service";
import { ScoringService } from "../scoring/scoring.service";
import type { AuthUser } from "../auth/auth.types";

/** Field leaders earn recruit points; HQ/state onboard administratively (no points). */
const FIELD_LEADER: Role[] = [
  "booth_leader",
  "mandal_leader",
  "constituency_leader",
  "district_leader",
];

@Injectable()
export class TeamService {
  private readonly log = new Logger("TeamService");

  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly scoring: ScoringService,
  ) {}

  private isGlobal(role: Role): boolean {
    return role === "hq_admin" || role === "state_admin";
  }

  /** The actor may manage (create under / onboard into / view) this unit? */
  async assertCanManageUnit(actor: AuthUser, orgUnitId: string): Promise<void> {
    if (this.isGlobal(actor.role)) return;
    if (!LEADER_ROLES.includes(actor.role)) {
      throw new ForbiddenException("Only leaders can manage teams.");
    }
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
    const subtree = await this.org.getDescendantIds(me.orgUnitId);
    if (!subtree.includes(orgUnitId)) {
      throw new ForbiddenException("You can only manage units within your own area.");
    }
  }

  /** Units the actor may act on (their subtree; whole tree for HQ/state) — drives pickers. */
  async manageableUnits(actor: AuthUser): Promise<OrgUnitNode[]> {
    const tree = await this.org.getTree();
    if (this.isGlobal(actor.role)) return tree;
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
    const ids = new Set(await this.org.getDescendantIds(me.orgUnitId));
    return tree.filter((n) => ids.has(n.id));
  }

  async createUnit(actor: AuthUser, dto: CreateOrgUnitDto): Promise<OrgUnitNode> {
    await this.assertCanManageUnit(actor, dto.parentId);
    const parent = await this.prisma.orgUnit.findUniqueOrThrow({ where: { id: dto.parentId } });
    const expected = childTypeOf(parent.type as OrgUnitType);
    if (!expected) {
      throw new BadRequestException(`A ${parent.type} is the lowest level and cannot contain sub-units.`);
    }
    if (dto.type !== expected) {
      throw new BadRequestException(
        `Under a ${ORG_TYPE_LABEL[parent.type as OrgUnitType]} you can only create a ${ORG_TYPE_LABEL[expected]}.`,
      );
    }
    const unit = await this.prisma.orgUnit.create({
      data: { name: dto.name, type: dto.type, parentId: dto.parentId },
    });
    return {
      id: unit.id,
      name: unit.name,
      type: unit.type as OrgUnitType,
      parentId: unit.parentId,
      childrenCount: 0,
      memberCount: 0,
    };
  }

  async onboardMember(actor: AuthUser, dto: OnboardMemberDto): Promise<OnboardResult> {
    await this.assertCanManageUnit(actor, dto.orgUnitId);
    if (!assignableRoles(actor.role).includes(dto.role)) {
      throw new ForbiddenException(`You are not allowed to assign the ${dto.role} role.`);
    }
    const unit = await this.prisma.orgUnit.findUniqueOrThrow({ where: { id: dto.orgUnitId } });
    if (!roleFitsUnit(dto.role, unit.type as OrgUnitType)) {
      throw new BadRequestException(
        `A ${dto.role.replace(/_/g, " ")} cannot be placed in a ${ORG_TYPE_LABEL[unit.type as OrgUnitType]}.`,
      );
    }
    const existing = await this.prisma.user.findUnique({ where: { phone: dto.phone } });
    if (existing) throw new ConflictException("That phone number is already registered.");

    const user = await this.prisma.user.create({
      data: {
        name: dto.name,
        phone: dto.phone,
        role: dto.role,
        orgUnitId: dto.orgUnitId,
        designation: dto.designation ?? null,
        preferredLanguage: DEFAULT_LANGUAGE,
        tier: "karyakarta",
        recruitedById: actor.id,
        recruitedAt: new Date(),
      },
    });

    // Reward field leaders for growing the network (the self-amplifying loop).
    let recruiterPointsAwarded = 0;
    if (FIELD_LEADER.includes(actor.role)) {
      const res = await this.scoring.award(actor.id, "recruit_initial", SCORING.RECRUIT_INITIAL, {
        recruitedUserId: user.id,
      });
      recruiterPointsAwarded = res.pointsAwarded;
    }

    return { member: await this.toRow(user.id), recruiterPointsAwarded };
  }

  /** Yourself, or someone whose role you are allowed to assign. */
  private canEditMember(actor: AuthUser, member: { id: string; role: string }): boolean {
    return member.id === actor.id || adminAssignableRoles(actor.role).includes(member.role as Role);
  }

  /**
   * Bulk import (HQ/state admin only — enforced at the controller).
   * Each row: find the org unit by name (case-insensitive, any level),
   * then create the member (role: worker) or update an existing one's
   * name / designation / unit. Designation is admin-controlled — this and
   * the onboard/roster flows are the only ways it changes.
   */
  async importMembers(
    actor: AuthUser,
    rows: ImportMemberRow[],
  ): Promise<ImportMembersResult> {
    const units = await this.prisma.orgUnit.findMany();
    const unitsByName = new Map<string, typeof units>();
    for (const u of units) {
      const key = u.name.trim().toLowerCase();
      unitsByName.set(key, [...(unitsByName.get(key) ?? []), u]);
    }

    const results: ImportRowResult[] = [];
    let created = 0;
    let updated = 0;
    let failed = 0;

    for (const row of rows) {
      const name = row.name.trim();
      // Normalize phone: keep digits, accept 10-digit Indian numbers or full +91…
      const digits = row.phone.replace(/\D/g, "");
      const phone =
        /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : /^91[6-9]\d{9}$/.test(digits) ? `+${digits}` : null;
      const matches = unitsByName.get(row.orgUnitName.trim().toLowerCase()) ?? [];
      const unit = matches[0];

      if (!phone) {
        results.push({ phone: row.phone, name, status: "failed", reason: "Invalid phone number" });
        failed++;
        continue;
      }
      if (!unit) {
        results.push({ phone, name, status: "failed", reason: `Unit "${row.orgUnitName}" not found` });
        failed++;
        continue;
      }
      if (matches.length > 1) {
        // Guessing would quietly file people in the wrong area.
        const reason = `${matches.length} units are named "${row.orgUnitName}" — add this member from the unit's own page`;
        results.push({ phone, name, status: "failed", reason });
        failed++;
        continue;
      }

      const designation = row.designation?.trim();
      try {
        const existing = await this.prisma.user.findUnique({ where: { phone } });
        if (existing) {
          if (!this.canEditMember(actor, existing)) {
            const reason = `You cannot change a ${existing.role.replace(/_/g, " ")}`;
            results.push({ phone, name, status: "failed", reason });
            failed++;
            continue;
          }
          if (!roleFitsUnit(existing.role as Role, unit.type as OrgUnitType) && existing.orgUnitId !== unit.id) {
            const reason = `Already a ${existing.role.replace(/_/g, " ")} — cannot be moved to a ${ORG_TYPE_LABEL[unit.type as OrgUnitType]}`;
            results.push({ phone, name, status: "failed", reason });
            failed++;
            continue;
          }
          await this.prisma.user.update({
            where: { id: existing.id },
            data: {
              name,
              orgUnitId: unit.id,
              // A sheet without this column must not wipe existing designations.
              ...(designation ? { designation } : {}),
            },
          });
          results.push({ phone, name, status: "updated" });
          updated++;
        } else {
          await this.prisma.user.create({
            data: {
              name,
              phone,
              role: "worker",
              orgUnitId: unit.id,
              designation: designation || null,
              preferredLanguage: DEFAULT_LANGUAGE,
              tier: "karyakarta",
              recruitedById: actor.id,
              recruitedAt: new Date(),
            },
          });
          results.push({ phone, name, status: "created" });
          created++;
        }
      } catch (e) {
        this.log.error(`Import row failed: ${(e as Error).message}`);
        results.push({ phone, name, status: "failed", reason: "Could not save this row" });
        failed++;
      }
    }

    return { created, updated, failed, results };
  }

  /**
   * Leader/admin updates an existing member's designation. Permission:
   * the member must be inside the actor's subtree (whole tree for HQ/state).
   */
  async updateMemberDesignation(
    actor: AuthUser,
    memberId: string,
    designation: string,
  ): Promise<OrgMemberRow> {
    const member = await this.prisma.user.findUnique({ where: { id: memberId } });
    if (!member) throw new BadRequestException("Member not found.");
    await this.assertCanManageUnit(actor, member.orgUnitId);
    if (!this.canEditMember(actor, member)) {
      throw new ForbiddenException("You cannot change someone at or above your own level.");
    }
    await this.prisma.user.update({
      where: { id: memberId },
      data: { designation: designation.trim() || null },
    });
    return this.toRow(memberId);
  }

  /** Members in a unit (or its whole subtree when subtree=true). */
  async listMembers(
    actor: AuthUser,
    orgUnitId: string,
    subtree = false,
  ): Promise<OrgMemberRow[]> {
    await this.assertCanManageUnit(actor, orgUnitId);
    const ids = subtree ? await this.org.getDescendantIds(orgUnitId) : [orgUnitId];
    const users = await this.prisma.user.findMany({
      where: { orgUnitId: { in: ids }, ...REAL_MEMBER },
      include: { orgUnit: true },
      orderBy: [{ lifetimeReputation: "desc" }],
    });
    return users.map((u) => this.mapRow(u));
  }

  private async toRow(userId: string): Promise<OrgMemberRow> {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { orgUnit: true },
    });
    return this.mapRow(u);
  }

  private mapRow(u: {
    id: string;
    name: string;
    phone: string;
    photoUrl: string | null;
    role: string;
    tier: any;
    designation: string | null;
    orgUnitId: string;
    orgUnit: { name: string };
    lifetimeReputation: number;
    weeklyLeaguePoints: number;
    membershipActive: boolean;
  }): OrgMemberRow {
    return {
      id: u.id,
      name: u.name,
      phone: u.phone,
      photoUrl: u.photoUrl,
      role: u.role as Role,
      tier: u.tier,
      designation: u.designation,
      orgUnitId: u.orgUnitId,
      orgUnitName: u.orgUnit.name,
      lifetimeReputation: u.lifetimeReputation,
      weeklyLeaguePoints: u.weeklyLeaguePoints,
      membershipActive: u.membershipActive,
      isLeader: LEADER_ROLES.includes(u.role as Role),
    };
  }
}
