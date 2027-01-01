import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type {
  AdminGrievanceRow,
  AdminStats,
  AdminUserRow,
  AdminUpdateUserDto,
  NewsItem,
  GrievanceStatus,
  OrgUnitType,
  Role,
  WorkerSkillRow,
  Tier,
} from "@pw/shared";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { ScoringService } from "../scoring/scoring.service";
import { REAL_MEMBER } from "../users/account-deletion.service";
import { PushService } from "../push/push.service";
import { OrgService } from "../org/org.service";
import {
  adminAssignableRoles,
  LEADER_ROLES,
  ORG_TYPE_LABEL,
  Role as RoleEnum,
  roleFitsUnit,
} from "@pw/shared";
import type { AuthUser } from "../auth/auth.types";

/** Human-readable labels for push notification bodies (mirrors admin UI). */
const ROLE_LABELS: Record<string, string> = {
  worker: "Worker",
  booth_leader: "Booth Leader",
  mandal_leader: "Mandal Leader / Ward Leader",
  constituency_leader: "Constituency Leader",
  district_leader: "District Leader",
  state_admin: "State Admin",
  hq_admin: "HQ Admin",
};

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scoring: ScoringService,
    private readonly push: PushService,
    private readonly org: OrgService,
  ) {}

  /** Door-to-door totals, latest contacts and per-booth counts. */
  async canvassingStats() {
    const [bySentiment, byBooth, recent] = await Promise.all([
      this.prisma.voterContact.groupBy({ by: ["sentiment"], _count: { _all: true } }),
      this.prisma.voterContact.groupBy({ by: ["boothId"], _count: { _all: true } }),
      this.prisma.voterContact.findMany({
        orderBy: { createdAt: "desc" },
        take: 20,
        include: { booth: { select: { name: true } } },
      }),
    ]);
    const units = await this.prisma.orgUnit.findMany({
      where: { id: { in: byBooth.map((b) => b.boothId) } },
      select: { id: true, name: true },
    });
    const nameOf = new Map(units.map((u) => [u.id, u.name]));
    const count = (s: string) => bySentiment.find((g) => g.sentiment === s)?._count._all ?? 0;
    return {
      total: bySentiment.reduce((sum, g) => sum + g._count._all, 0),
      positive: count("positive"),
      neutral: count("neutral"),
      negative: count("negative"),
      undecided: count("undecided"),
      recentContacts: recent.map(({ booth, ...c }) => ({ ...c, boothName: booth.name })),
      boothCoverage: byBooth
        .map((b) => ({ boothId: b.boothId, boothName: nameOf.get(b.boothId) ?? null, count: b._count._all }))
        .sort((a, b) => b.count - a.count),
    };
  }

  /** Aggregate dashboard numbers for HQ/state admins. */
  async getStats(): Promise<AdminStats> {
    const [
      workers,
      membersActive,
      creativesTotal,
      creativesPublished,
      mcmcCertified,
      totalShares,
      reachAgg,
      events,
      top,
    ] = await this.prisma.$transaction([
      this.prisma.user.count({ where: { role: "worker", ...REAL_MEMBER } }),
      this.prisma.user.count({ where: { membershipActive: true } }),
      this.prisma.creative.count(),
      this.prisma.creative.count({ where: { published: true } }),
      this.prisma.creative.count({ where: { published: true, mcmcCertified: true } }),
      this.prisma.shareEvent.count(),
      this.prisma.reachEvent.aggregate({ _sum: { uniqueCount: true } }),
      this.prisma.event.count(),
      this.prisma.user.findMany({
        where: REAL_MEMBER,
        orderBy: [{ weeklyLeaguePoints: "desc" }, { lifetimeReputation: "desc" }],
        take: 5,
        select: { id: true, name: true, tier: true, weeklyLeaguePoints: true },
      }),
    ]);

    // groupBy is run outside the transaction tuple so its element type isn't
    // widened into a union (which loses the _count._all shape).
    const grievanceGroups = await this.prisma.grievance.groupBy({
      by: ["status"],
      _count: { _all: true },
      orderBy: { status: "asc" },
    });

    // Seed every status to 0 so the shape is stable, then fill from groupBy.
    const grievances: Record<GrievanceStatus, number> = {
      open: 0,
      routed: 0,
      in_progress: 0,
      resolved: 0,
      rejected: 0,
    };
    for (const g of grievanceGroups) {
      grievances[g.status as GrievanceStatus] = g._count._all;
    }

    return {
      workers,
      membersActive,
      creativesTotal,
      creativesPublished,
      mcmcCertified,
      totalShares,
      totalReach: reachAgg._sum.uniqueCount ?? 0,
      grievances: {
        ...grievances,
        open: grievances.open,
        inProgress: grievances.in_progress,
        resolved: grievances.resolved,
      },
      events,
      topPerformers: top.map((u) => ({
        userId: u.id,
        name: u.name,
        tier: u.tier as Tier,
        weeklyLeaguePoints: u.weeklyLeaguePoints,
      })),
    };
  }

  /** All grievances (optionally filtered by status), newest first, with filer info. */
  async listGrievances(status?: GrievanceStatus): Promise<AdminGrievanceRow[]> {
    const where: Prisma.GrievanceWhereInput = status ? { status } : {};
    const rows = await this.prisma.grievance.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        filedBy: { select: { name: true, orgUnit: { select: { name: true } } } },
      },
    });
    return rows.map((g) => ({
      id: g.id,
      title: g.title,
      category: g.category,
      description: g.description,
      citizenName: g.citizenName,
      citizenPhone: g.citizenPhone,
      location: g.location,
      status: g.status as GrievanceStatus,
      createdAt: g.createdAt.toISOString(),
      filedByName: g.filedBy?.name ?? "Unknown",
      boothName: g.filedBy?.orgUnit?.name ?? null,
    }));
  }

  /** Update a grievance's workflow status; stamps resolvedAt on resolve. */
  async updateGrievanceStatus(
    id: string,
    status: GrievanceStatus,
  ): Promise<AdminGrievanceRow> {
    const existing = await this.prisma.grievance.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Grievance not found");

    const updated = await this.prisma.grievance.update({
      where: { id },
      data: {
        status,
        resolvedAt: status === "resolved" ? (existing.resolvedAt ?? new Date()) : null,
      },
      include: {
        filedBy: { select: { name: true, orgUnit: { select: { name: true } } } },
      },
    });
    return {
      id: updated.id,
      title: updated.title,
      category: updated.category,
      description: updated.description,
      citizenName: updated.citizenName,
      citizenPhone: updated.citizenPhone,
      location: updated.location,
      status: updated.status as GrievanceStatus,
      createdAt: updated.createdAt.toISOString(),
      filedByName: updated.filedBy?.name ?? "Unknown",
      boothName: updated.filedBy?.orgUnit?.name ?? null,
    };
  }

  resetWeekly() {
    // Manual trigger mirrors the Monday cron: settle the league, then zero.
    return this.scoring.runWeeklyRollover();
  }

  applyDecay() {
    return this.scoring.applyDecayForInactive();
  }

  private toUserRow(u: any): AdminUserRow {
    return {
      id: u.id,
      name: u.name,
      phone: u.phone,
      photoUrl: u.photoUrl ?? null,
      role: u.role as Role,
      tier: u.tier as Tier,
      designation: u.designation ?? null,
      orgUnitId: u.orgUnitId,
      orgUnitName: u.orgUnit?.name ?? "",
      orgUnitType: (u.orgUnit?.type ?? "booth") as OrgUnitType,
      isLeader: LEADER_ROLES.includes(u.role as Role),
      lifetimeReputation: u.lifetimeReputation,
      weeklyLeaguePoints: u.weeklyLeaguePoints,
      membershipActive: u.membershipActive,
      createdAt: u.createdAt.toISOString(),
    };
  }

  /** List users with optional search/filter */
  async listUsers(opts: { search?: string; role?: string; orgUnitId?: string }): Promise<AdminUserRow[]> {
    const where: Prisma.UserWhereInput = { AND: [REAL_MEMBER] };
    if (opts.search?.trim()) {
      const s = opts.search.trim();
      where.OR = [
        { name: { contains: s, mode: "insensitive" } },
        { phone: { contains: s } },
      ];
    }
    if (opts.role) {
      const role = RoleEnum.safeParse(opts.role);
      if (!role.success) throw new BadRequestException("Invalid role filter");
      where.role = role.data;
    }
    if (opts.orgUnitId) {
      // Include subtree
      const ids = await this.getSubtreeIds(opts.orgUnitId);
      where.orgUnitId = { in: ids };
    }

    const users = await this.prisma.user.findMany({
      where,
      orderBy: [{ role: "asc" }, { name: "asc" }],
      include: { orgUnit: { select: { name: true, type: true } } },
      take: 200,
    });

    return users.map((u) => this.toUserRow(u));
  }

  private async getSubtreeIds(rootId: string): Promise<string[]> {
    const all = await this.prisma.orgUnit.findMany({ select: { id: true, parentId: true } });
    const children = new Map<string, string[]>();
    for (const u of all) {
      if (u.parentId) {
        if (!children.has(u.parentId)) children.set(u.parentId, []);
        children.get(u.parentId)!.push(u.id);
      }
    }
    const result: string[] = [];
    const queue = [rootId];
    while (queue.length) {
      const id = queue.shift()!;
      result.push(id);
      queue.push(...(children.get(id) ?? []));
    }
    return result;
  }

  /** Admin update: role, orgUnit, name, designation */
  async updateUser(actor: AuthUser, id: string, dto: AdminUpdateUserDto): Promise<AdminUserRow> {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("User not found");
    await this.assertCanUpdateUser(actor, existing, dto);

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.role !== undefined ? { role: dto.role } : {}),
        ...(dto.orgUnitId !== undefined ? { orgUnitId: dto.orgUnitId } : {}),
        ...(dto.designation !== undefined ? { designation: dto.designation } : {}),
      },
      include: { orgUnit: { select: { name: true, type: true } } },
    });

    // Send a push notification when a user is newly appointed to a leader role.
    if (dto.role !== undefined && dto.role !== existing.role && LEADER_ROLES.includes(dto.role as Role)) {
      const roleName = ROLE_LABELS[dto.role] ?? dto.role;
      try {
        await this.push.pushToUser(
          id,
          "మీరు నియమితులయ్యారు! (You've been appointed!)",
          `మీరు ఇప్పుడు పార్టీలో ${roleName}. మీ టీమ్‌ను నిర్వహించడానికి యాప్ తెరవండి.`,
          { type: "role_change", role: dto.role },
        );
      } catch {
        // Non-fatal: push delivery failure must not block the update response.
      }
    }

    return this.toUserRow(updated);
  }

  /** Role hierarchy: nobody may grant, or edit someone holding, a role above their reach. */
  private async assertCanUpdateUser(
    actor: AuthUser,
    existing: { id: string; role: string; orgUnitId: string },
    dto: AdminUpdateUserDto,
  ): Promise<void> {
    const allowed = adminAssignableRoles(actor.role);
    const isSelf = existing.id === actor.id;
    const roleChanged = dto.role !== undefined && dto.role !== existing.role;
    const unitChanged = dto.orgUnitId !== undefined && dto.orgUnitId !== existing.orgUnitId;

    if (!isSelf && !allowed.includes(existing.role as Role)) {
      throw new ForbiddenException("You cannot edit someone with the same or a higher role.");
    }
    if (roleChanged) {
      // Also guarantees there is always at least one HQ admin left.
      if (isSelf) throw new ForbiddenException("You cannot change your own role.");
      if (!allowed.includes(dto.role!)) {
        throw new ForbiddenException(`You are not allowed to assign the ${dto.role} role.`);
      }
    }
    if (!roleChanged && !unitChanged) return;

    const role = (dto.role ?? existing.role) as Role;
    const unit = await this.prisma.orgUnit.findUnique({
      where: { id: dto.orgUnitId ?? existing.orgUnitId },
    });
    if (!unit) throw new BadRequestException("Org unit not found");
    // hq_admin sits outside the unit hierarchy, so it may live in any unit.
    if (role !== "hq_admin" && !roleFitsUnit(role, unit.type as OrgUnitType)) {
      throw new BadRequestException(
        `A ${ROLE_LABELS[role] ?? role} cannot be placed in a ${ORG_TYPE_LABEL[unit.type as OrgUnitType]}. Change the unit and the role together.`,
      );
    }
  }

  /** Create a news item */
  async createNews(dto: { title: string; body: string; imageUrl?: string | null; sourceUrl?: string | null; orgUnitId?: string }): Promise<NewsItem> {
    const item = await this.prisma.newsItem.create({
      data: {
        title: dto.title,
        body: dto.body,
        imageUrl: dto.imageUrl ?? null,
        sourceUrl: dto.sourceUrl ?? null,
        orgUnitId: dto.orgUnitId ?? null,
        publishedAt: new Date(),
      },
      include: { orgUnit: { select: { name: true } } },
    });
    return {
      id: item.id,
      title: item.title,
      body: item.body,
      imageUrl: item.imageUrl ?? null,
      sourceUrl: item.sourceUrl ?? null,
      publishedAt: item.publishedAt.toISOString(),
      orgUnitId: item.orgUnitId ?? null,
      orgUnitName: item.orgUnit?.name ?? null,
    };
  }

  /** List all news items newest first */
  async listNews(): Promise<NewsItem[]> {
    const items = await this.prisma.newsItem.findMany({
      orderBy: { publishedAt: "desc" },
      include: { orgUnit: { select: { name: true } } },
      take: 100,
    });
    return items.map((item) => ({
      id: item.id,
      title: item.title,
      body: item.body,
      imageUrl: item.imageUrl ?? null,
      sourceUrl: item.sourceUrl ?? null,
      publishedAt: item.publishedAt.toISOString(),
      orgUnitId: item.orgUnitId ?? null,
      orgUnitName: item.orgUnit?.name ?? null,
    }));
  }

  /**
   * All org units (full tree, no role-scoping) — used by admin People section
   * so admins can reassign any user to any unit.
   */
  listOrgUnits() {
    return this.org.getTree();
  }

  /**
   * Search workers by skill and/or language for task assignment.
   * At least one of skill or lang must be provided; returns up to 100 matches.
   */
  async searchWorkersBySkill(opts: {
    skill?: string;
    lang?: string;
    availability?: string;
    orgUnitId?: string;
  }): Promise<WorkerSkillRow[]> {
    const profileWhere: Record<string, unknown> = {};
    if (opts.skill) {
      profileWhere.skills = { has: opts.skill };
    }
    if (opts.lang) {
      profileWhere.languages = { has: opts.lang };
    }
    if (opts.availability) {
      profileWhere.availability = opts.availability;
    }

    const orgUnitIds = opts.orgUnitId ? await this.getSubtreeIds(opts.orgUnitId) : undefined;

    const users = await this.prisma.user.findMany({
      where: {
        workerProfile: { is: profileWhere as Prisma.WorkerProfileWhereInput },
        ...(orgUnitIds ? { orgUnitId: { in: orgUnitIds } } : {}),
      },
      include: {
        orgUnit: { select: { name: true } },
        workerProfile: true,
      },
      orderBy: { name: "asc" },
      take: 100,
    });

    return users.map((u) => ({
      userId: u.id,
      name: u.name,
      phone: u.phone,
      photoUrl: u.photoUrl ?? null,
      role: u.role as Role,
      orgUnitId: u.orgUnitId,
      orgUnitName: u.orgUnit?.name ?? "",
      skills: u.workerProfile?.skills ?? [],
      languages: u.workerProfile?.languages ?? [],
      availability: u.workerProfile?.availability ?? "weekends",
      bio: u.workerProfile?.bio ?? null,
    }));
  }
}
