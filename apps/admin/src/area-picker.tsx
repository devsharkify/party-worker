"use client";
/** Pick an area step by step: district, constituency, mandal, booth. */
import { useMemo } from "react";
import type { UnitType, VoterUnit } from "./voters-shared";

const TYPE_LABEL: Record<UnitType, string> = {
  state: "state",
  district: "district",
  constituency: "constituency",
  mandal: "mandal",
  booth: "booth",
};

export function AreaPicker({
  units,
  value,
  onChange,
}: {
  units: VoterUnit[] | null;
  value: VoterUnit | null;
  onChange: (unit: VoterUnit | null) => void;
}) {
  const { byId, childrenOf, roots } = useMemo(() => {
    const ids = new Map((units ?? []).map((u) => [u.id, u]));
    const kids = new Map<string, VoterUnit[]>();
    const tops: VoterUnit[] = [];
    for (const u of units ?? []) {
      if (u.parentId && ids.has(u.parentId)) kids.set(u.parentId, [...(kids.get(u.parentId) ?? []), u]);
      else tops.push(u);
    }
    for (const list of kids.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return { byId: ids, childrenOf: kids, roots: tops };
  }, [units]);

  if (!units) return <p className="text-sm text-slate-500">Loading areas…</p>;

  // The single top unit (the state) needs no box of its own.
  const top = roots.length === 1 ? roots[0]! : null;
  const path: VoterUnit[] = [];
  for (let u = value; u && u.id !== top?.id; u = u.parentId ? (byId.get(u.parentId) ?? null) : null) path.unshift(u);

  const steps = [top ? (childrenOf.get(top.id) ?? []) : roots, ...path.map((u) => childrenOf.get(u.id) ?? [])].filter(
    (options) => options.length > 0,
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      {steps.map((options, level) => {
        const kind = TYPE_LABEL[options[0]!.type];
        return (
          <select
            key={path[level - 1]?.id ?? "top"}
            aria-label={`Choose ${kind}`}
            value={path[level]?.id ?? ""}
            onChange={(e) => onChange(byId.get(e.target.value) ?? path[level - 1] ?? null)}
            className="min-h-11 max-w-[16rem] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700"
          >
            <option value="">{level === 0 ? `All ${plural(kind)}` : `Every ${kind}`}</option>
            {options.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.voterCount.toLocaleString("en-IN")})
              </option>
            ))}
          </select>
        );
      })}
    </div>
  );
}

function plural(kind: string): string {
  return kind === "constituency" ? "constituencies" : `${kind}s`;
}
