"use client";
/** HQ adds the elections the party fights. Workers in the chosen areas see them in the app. */
import { useCallback, useEffect, useState } from "react";
import { isMlc, type ContactCounts, type ElectionKind, type ElectionView } from "@pw/shared";
import { useAdmin } from "./admin-auth";
import { ElectionForm } from "./election-form";
import { EmptyState, SectionHeader, SkeletonRow, useToast } from "./ui";
import type { VoterUnit } from "./voters-shared";

export type AdminElection = ElectionView & { contacts: ContactCounts | null };

export const KIND_LABEL: Record<ElectionKind, string> = {
  assembly_bypoll: "Assembly by-election",
  mlc_graduates: "MLC, graduates",
  mlc_teachers: "MLC, teachers",
  local_body: "Local body election",
};

export function ElectionsSection() {
  const { api } = useAdmin();
  const { toast } = useToast();
  const [elections, setElections] = useState<AdminElection[] | null>(null);
  const [units, setUnits] = useState<VoterUnit[] | null>(null);
  const [error, setError] = useState<string>();
  const [editing, setEditing] = useState<AdminElection | "new" | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, areas] = await Promise.all([api<AdminElection[]>("/elections/all"), api<VoterUnit[]>("/voters/units")]);
      setElections(list);
      setUnits(areas);
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api]);
  useEffect(() => void load(), [load]);

  async function setActive(election: AdminElection, isActive: boolean) {
    try {
      await api(`/elections/${election.id}`, { method: "PATCH", body: JSON.stringify({ isActive }) });
      toast(isActive ? "Shown in the app again." : "Hidden from the app. Nothing was deleted.", "success");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  if (error && !elections) return <EmptyState title="Could not load elections" message={error} />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHeader title="Elections" count={elections?.length} />
        {editing ? null : (
          <button onClick={() => setEditing("new")} className="min-h-11 rounded-lg bg-saffron px-5 font-bold text-navydark hover:brightness-95">
            Add election
          </button>
        )}
      </div>

      {editing ? (
        <ElectionForm
          key={editing === "new" ? "new" : editing.id}
          election={editing === "new" ? null : editing}
          units={units}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}

      {!elections ? (
        <SkeletonRow />
      ) : elections.length === 0 ? (
        <EmptyState title="No elections yet" message="Add the by-election and the MLC elections here. Workers in those areas then see them in the app." />
      ) : (
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {elections.map((e) => (
            <li key={e.id} className="flex flex-wrap items-start justify-between gap-4 p-5">
              <div className="min-w-0 flex-1 basis-72">
                <div className="text-sm font-semibold text-slate-500">
                  {KIND_LABEL[e.kind]}
                  {e.isActive ? "" : ", hidden from the app"}
                </div>
                <div className="text-lg font-bold text-navy">{e.title}</div>
                <div className="mt-1 text-sm text-slate-700">{e.candidateName ? `Our candidate: ${e.candidateName}` : "No candidate added"}</div>
                <div className="text-sm text-slate-700">{e.pollDate ? `Polling: ${longDate(e.pollDate)}${e.pollHours ? `, ${e.pollHours}` : ""}` : "Polling date not announced"}</div>
                <div className="text-sm text-slate-500">{e.areas.map((a) => a.name).join(", ")}</div>
                {isMlc(e.kind) && e.contacts ? (
                  <div className="mt-2 text-sm font-semibold text-slate-700">
                    {e.contacts.total.toLocaleString("en-IN")} people listed, {e.contacts.supporters.toLocaleString("en-IN")} with us,{" "}
                    {e.contacts.onRoll.toLocaleString("en-IN")} on the voter list, {e.contacts.voted.toLocaleString("en-IN")} voted
                  </div>
                ) : null}
              </div>
              <div className="flex gap-2">
                <button onClick={() => setEditing(e)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-navy hover:bg-slate-50">
                  Edit
                </button>
                <button onClick={() => void setActive(e, !e.isActive)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  {e.isActive ? "Hide" : "Show"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const longDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
