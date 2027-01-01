import { ForbiddenException, Injectable } from "@nestjs/common";
import type { OrgUnitNode, OrgUnitType, Role } from "@pw/shared";
import { PrismaService } from "../prisma/prisma.service";
import { REAL_MEMBER } from "../users/account-deletion.service";

export interface OrgRow {
  id: string;
  name: string;
  type: OrgUnitType;
  parentId: string | null;
}

const LEVEL_ORDER: OrgUnitType[] = ["state", "district", "constituency", "mandal", "booth"];

export interface ScopedUser {
  id: string;
  role: Role;
}

/** HQ and state admins are not limited to one part of the tree. */
export const isGlobalRole = (role: Role): boolean => role === "hq_admin" || role === "state_admin";

/** Add each unit's own count to itself and every ancestor. */
export function rollUpCounts(
  units: { id: string; parentId: string | null }[],
  direct: Map<string, number>,
): Map<string, number> {
  const parentOf = new Map(units.map((u) => [u.id, u.parentId]));
  const totals = new Map<string, number>();
  for (const [unitId, count] of direct) {
    const seen = new Set<string>();
    let cur: string | null = unitId;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      totals.set(cur, (totals.get(cur) ?? 0) + count);
      cur = parentOf.get(cur) ?? null;
    }
  }
  return totals;
}

@Injectable()
export class OrgService {
  constructor(private readonly prisma: PrismaService) {}

  async rows(): Promise<OrgRow[]> {
    const all = await this.prisma.orgUnit.findMany({
      select: { id: true, name: true, type: true, parentId: true },
    });
    return all as OrgRow[];
  }

  /** All org unit ids in the subtrees rooted at these units (inclusive). */
  async getDescendantIds(...orgUnitIds: string[]): Promise<string[]> {
    const all = await this.rows();
    const childrenOf = new Map<string, string[]>();
    for (const r of all) {
      if (r.parentId) {
        const arr = childrenOf.get(r.parentId) ?? [];
        arr.push(r.id);
        childrenOf.set(r.parentId, arr);
      }
    }
    const out: string[] = [];
    const stack = [...orgUnitIds];
    while (stack.length) {
      const id = stack.pop()!;
      out.push(id);
      for (const c of childrenOf.get(id) ?? []) stack.push(c);
    }
    return out;
  }

  /** Units the user is responsible for (own subtree); null means every unit. */
  async managedUnitIds(user: ScopedUser): Promise<string[] | null> {
    if (isGlobalRole(user.role)) return null;
    return this.getDescendantIds(await this.unitOf(user.id));
  }

  /** Units whose content the user may read: own subtree plus everything above it. */
  async visibleUnitIds(user: ScopedUser): Promise<string[] | null> {
    if (isGlobalRole(user.role)) return null;
    const unitId = await this.unitOf(user.id);
    const [below, above] = await Promise.all([
      this.getDescendantIds(unitId),
      this.getAncestorChain(unitId),
    ]);
    return [...new Set([...below, ...above.map((u) => u.id)])];
  }

  async assertManages(user: ScopedUser, orgUnitId: string): Promise<void> {
    const ids = await this.managedUnitIds(user);
    if (ids && !ids.includes(orgUnitId)) {
      throw new ForbiddenException("That unit is outside your area.");
    }
  }

  async assertCanSee(user: ScopedUser, orgUnitId: string | null): Promise<void> {
    if (orgUnitId === null) return;
    const ids = await this.visibleUnitIds(user);
    if (ids && !ids.includes(orgUnitId)) {
      throw new ForbiddenException("That unit is outside your area.");
    }
  }

  async unitOf(userId: string): Promise<string> {
    const me = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { orgUnitId: true },
    });
    return me.orgUnitId;
  }

  /** Walk up from orgUnitId to find the ancestor (or self) of the given level. */
  async getAncestorAtLevel(
    orgUnitId: string,
    level: OrgUnitType,
  ): Promise<OrgRow | null> {
    const all = await this.rows();
    const byId = new Map(all.map((r) => [r.id, r]));
    let cur = byId.get(orgUnitId) ?? null;
    while (cur) {
      if (cur.type === level) return cur;
      cur = cur.parentId ? byId.get(cur.parentId) ?? null : null;
    }
    return null;
  }

  /** The chain of (level -> orgUnit) from the user's unit up to state. */
  async getAncestorChain(orgUnitId: string): Promise<OrgRow[]> {
    const all = await this.rows();
    const byId = new Map(all.map((r) => [r.id, r]));
    const chain: OrgRow[] = [];
    let cur = byId.get(orgUnitId) ?? null;
    while (cur) {
      chain.push(cur);
      cur = cur.parentId ? byId.get(cur.parentId) ?? null : null;
    }
    return chain;
  }

  /** Election readiness: which of the caller's booths had a worker active in the last 7 days. */
  async getBoothCoverage(user: ScopedUser) {
    const scope = await this.managedUnitIds(user);
    const booths = await this.prisma.orgUnit.findMany({
      where: { type: "booth", ...(scope ? { id: { in: scope } } : {}) },
      select: { id: true, name: true },
    });
    if (booths.length === 0) return { total: 0, covered: 0, uncovered: [] };

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 3600_000);
    const active = await this.prisma.user.groupBy({
      by: ["orgUnitId"],
      where: {
        orgUnitId: { in: booths.map((b) => b.id) },
        lastActiveAt: { gte: sevenDaysAgo },
      },
    });
    const coveredIds = new Set(active.map((r) => r.orgUnitId));
    const uncovered = booths.filter((b) => !coveredIds.has(b.id));
    return {
      total: booths.length,
      covered: booths.length - uncovered.length,
      uncovered: uncovered.slice(0, 30).map((b) => ({ id: b.id, name: b.name })),
    };
  }

  async getTree(): Promise<OrgUnitNode[]> {
    const all = await this.rows();
    const directChildren = new Map<string, number>();
    const directMembers = new Map<string, number>();
    for (const r of all) {
      if (r.parentId) directChildren.set(r.parentId, (directChildren.get(r.parentId) ?? 0) + 1);
    }
    const memberGroups = await this.prisma.user.groupBy({
      by: ["orgUnitId"],
      where: REAL_MEMBER,
      _count: { _all: true },
    });
    for (const g of memberGroups) directMembers.set(g.orgUnitId, g._count._all);

    return all
      .sort((a, b) => LEVEL_ORDER.indexOf(a.type) - LEVEL_ORDER.indexOf(b.type))
      .map((r) => ({
        id: r.id,
        name: r.name,
        type: r.type,
        parentId: r.parentId,
        childrenCount: directChildren.get(r.id) ?? 0,
        memberCount: directMembers.get(r.id) ?? 0,
      }));
  }
}
