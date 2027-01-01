import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import {
  LEADER_ROLE_BY_TYPE,
  rankByPoints,
  type LeagueLeader,
  type LeagueMember,
  type LeagueTeam,
  type TeamLeague,
} from "@pw/shared";
import { PrismaService } from "../prisma/prisma.service";
import { isGlobalRole, OrgService, rollUpCounts, type OrgRow } from "../org/org.service";
import type { AuthUser } from "../auth/auth.types";
import { REAL_MEMBER } from "../users/account-deletion.service";

const DAY_MS = 24 * 3600_000;
const ACTIVE_DAYS = 7;
const EVENT_DAYS = 30;
const MAX_MEMBERS = 100;

/** Teams compared side by side: names, points and activity only, never phone numbers. */
@Injectable()
export class LeagueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
  ) {}

  async getLeague(caller: AuthUser, unitId?: string): Promise<TeamLeague> {
    const [units, ownId] = await Promise.all([this.org.rows(), this.org.unitOf(caller.id)]);
    const byId = new Map(units.map((u) => [u.id, u]));
    const chain = chainOf(byId, ownId);
    const own = chain[0];
    if (!own) throw new NotFoundException("Your area was not found.");
    // Everyone may follow the race inside their constituency; wider leaders inside their own area.
    const home = chain.find((u) => u.type === "constituency") ?? own;
    const target = byId.get(unitId ?? home.id);
    if (!target) throw new NotFoundException("Area not found.");
    const above = chainOf(byId, target.id);
    const isGlobal = isGlobalRole(caller.role);
    if (!isGlobal && !above.some((u) => u.id === home.id)) throw new ForbiddenException("That area is outside your own.");

    const children = units.filter((u) => u.parentId === target.id);
    const [counts, leaders, members] = await Promise.all([
      this.countBelow(units, target),
      this.leadersOf([target, ...children]),
      children.length > 0 ? [] : this.membersOf(target),
    ]);
    const summarise = (u: OrgRow) => ({
      unitId: u.id,
      unitName: u.name,
      unitType: u.type,
      leader: leaders.get(u.id) ?? null,
      memberCount: counts.members.get(u.id) ?? 0,
      activeMembers: counts.active.get(u.id) ?? 0,
      weeklyPoints: counts.points.get(u.id) ?? 0,
      eventsHeld: counts.events.get(u.id) ?? 0,
    });

    const mine = new Set(chain.map((u) => u.id));
    const teams: LeagueTeam[] = rankByPoints(
      children
        .map((u) => ({ ...summarise(u), isMine: mine.has(u.id) }))
        .sort((a, b) => b.weeklyPoints - a.weeklyPoints || a.unitName.localeCompare(b.unitName)),
    );
    const path = above.slice(1).reverse();
    const from = isGlobal ? 0 : path.findIndex((u) => u.id === home.id);
    return {
      area: summarise(target),
      path: (from < 0 ? [] : path.slice(from)).map((u) => ({ unitId: u.id, unitName: u.name })),
      teams,
      members,
    };
  }

  /** Totals for every unit from the target down, added up by the database. */
  private async countBelow(units: OrgRow[], target: OrgRow) {
    // The top unit holds everyone, and listing every booth would exceed the database's limit.
    const inArea = target.parentId === null ? {} : { orgUnitId: { in: descendantsOf(units, target.id) } };
    const [people, active, events] = await Promise.all([
      this.prisma.user.groupBy({ by: ["orgUnitId"], where: { ...inArea, ...REAL_MEMBER }, _count: { _all: true }, _sum: { weeklyLeaguePoints: true } }),
      this.prisma.user.groupBy({
        by: ["orgUnitId"],
        where: { ...inArea, lastActiveAt: { gte: new Date(Date.now() - ACTIVE_DAYS * DAY_MS) } },
        _count: { _all: true },
      }),
      // An event counts once people came, so empty events cannot lift a team.
      this.prisma.event.groupBy({
        by: ["orgUnitId"],
        where: {
          ...(target.parentId === null ? { orgUnitId: { not: null } } : inArea),
          startsAt: { gte: new Date(Date.now() - EVENT_DAYS * DAY_MS), lte: new Date() },
          checkIns: { some: {} },
        },
        _count: { _all: true },
      }),
    ]);
    const total = <T extends { orgUnitId: string | null }>(rows: T[], value: (row: T) => number) =>
      rollUpCounts(units, new Map(rows.flatMap((r) => (r.orgUnitId ? [[r.orgUnitId, value(r)] as [string, number]] : []))));
    return {
      members: total(people, (r) => r._count._all),
      points: total(people, (r) => r._sum.weeklyLeaguePoints ?? 0),
      active: total(active, (r) => r._count._all),
      events: total(events, (r) => r._count._all),
    };
  }

  private async leadersOf(units: OrgRow[]): Promise<Map<string, LeagueLeader>> {
    const roleOf = new Map(units.map((u) => [u.id, LEADER_ROLE_BY_TYPE[u.type]]));
    const people = await this.prisma.user.findMany({
      where: { orgUnitId: { in: units.map((u) => u.id) }, role: { in: [...new Set(roleOf.values())] } },
      select: { id: true, name: true, photoUrl: true, role: true, orgUnitId: true },
      orderBy: { createdAt: "desc" },
    });
    // Written newest first, so the longest-serving leader stays when an area has two.
    return new Map(
      people
        .filter((p) => p.role === roleOf.get(p.orgUnitId))
        .map((p) => [p.orgUnitId, { userId: p.id, name: p.name, photoUrl: p.photoUrl }]),
    );
  }

  private async membersOf(unit: OrgRow): Promise<LeagueMember[]> {
    const people = await this.prisma.user.findMany({
      where: { orgUnitId: unit.id, ...REAL_MEMBER },
      select: { id: true, name: true, photoUrl: true, role: true, weeklyLeaguePoints: true },
      orderBy: [{ weeklyLeaguePoints: "desc" }, { createdAt: "asc" }],
      take: MAX_MEMBERS,
    });
    return rankByPoints(people.map((p) => ({ ...p, weeklyPoints: p.weeklyLeaguePoints }))).map((p) => ({
      userId: p.id,
      name: p.name,
      photoUrl: p.photoUrl,
      rank: p.rank,
      weeklyPoints: p.weeklyPoints,
      isLeader: p.role === LEADER_ROLE_BY_TYPE[unit.type],
    }));
  }
}

/** The unit and everything above it, nearest first. */
function chainOf(byId: Map<string, OrgRow>, id: string): OrgRow[] {
  const chain: OrgRow[] = [];
  for (let u = byId.get(id); u && !chain.includes(u); u = u.parentId ? byId.get(u.parentId) : undefined) chain.push(u);
  return chain;
}

function descendantsOf(units: OrgRow[], id: string): string[] {
  const childrenOf = new Map<string, string[]>();
  for (const u of units) if (u.parentId) childrenOf.set(u.parentId, [...(childrenOf.get(u.parentId) ?? []), u.id]);
  const found = [id];
  // The list grows while it is walked, level by level.
  for (const next of found) found.push(...(childrenOf.get(next) ?? []));
  return found;
}
