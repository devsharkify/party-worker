import type { OrgUnitNode } from "@pw/shared";

export interface OrderedUnit {
  unit: OrgUnitNode;
  /** "State / District / ... / Unit" */
  path: string;
}

/** Depth-first order, so every unit is listed directly under its own parent. */
export function orderTree(units: OrgUnitNode[]): OrderedUnit[] {
  const ids = new Set(units.map((u) => u.id));
  const childrenOf = new Map<string | null, OrgUnitNode[]>();
  for (const u of units) {
    const key = u.parentId && ids.has(u.parentId) ? u.parentId : null;
    childrenOf.set(key, [...(childrenOf.get(key) ?? []), u]);
  }
  const walk = (parentId: string | null, prefix: string): OrderedUnit[] =>
    [...(childrenOf.get(parentId) ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name))
      .flatMap((unit) => {
        const path = prefix ? `${prefix} / ${unit.name}` : unit.name;
        return [{ unit, path }, ...walk(unit.id, path)];
      });
  return walk(null, "");
}
