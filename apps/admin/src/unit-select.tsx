"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ORG_TYPE_LABEL, type OrgUnitNode } from "@pw/shared";
import { useAdmin } from "./admin-auth";
import { LoadError } from "./load-error";
import { orderTree } from "./org-tree";

/** Org-unit picker fed by GET /org/tree, each option showing its parent path. */
export function UnitSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { api } = useAdmin();
  const [units, setUnits] = useState<OrgUnitNode[] | null>(null);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    setError(undefined);
    try {
      setUnits(await api<OrgUnitNode[]>("/org/tree"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const options = useMemo(() => orderTree(units ?? []), [units]);

  if (error) return <LoadError message={error} onRetry={load} />;

  return (
    <select
      aria-label="Org unit"
      className="w-full rounded-lg border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-saffron disabled:opacity-60"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={units === null}
    >
      <option value="">{units === null ? "Loading units…" : "Select a unit…"}</option>
      {options.map(({ unit, path }) => (
        <option key={unit.id} value={unit.id}>
          {path} · {ORG_TYPE_LABEL[unit.type]}
        </option>
      ))}
    </select>
  );
}
