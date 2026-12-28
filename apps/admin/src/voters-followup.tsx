"use client";
/** Voters section: homes to visit again, and surveys that look wrong. */
import { useEffect, useState } from "react";
import { AreaPicker } from "./area-picker";
import { LoadError } from "./load-error";
import { EmptyState, SkeletonRow } from "./ui";
import { type ApiFn, buildQuery, formatDate, type VoterUnit } from "./voters-shared";

/** Load once per address; an old, slower answer never replaces a newer one. */
export function useLoad<T>(api: ApiFn, path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path });
  useEffect(() => {
    let isCurrent = true;
    api<T>(path)
      .then((data) => isCurrent && setState({ path, data }))
      .catch((e: Error) => isCurrent && setState({ path, error: e.message }));
    return () => {
      isCurrent = false;
    };
  }, [api, path]);
  const isLoading = state.path !== path || (!state.data && !state.error);
  return { data: state.data, error: isLoading ? undefined : state.error, isLoading };
}

function Loading() {
  return (
    <div className="space-y-3">
      {[0, 1, 2].map((i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Visit again                                                         */
/* ------------------------------------------------------------------ */

interface RevisitHouse {
  key: string;
  boothName: string;
  houseNo: string | null;
  name: string;
  green: number;
  yellow: number;
  red: number;
  reason: "split" | "undecided";
  lastVisitAt: string | null;
}

const REASON = {
  split: { label: "Family is split", className: "bg-rose-100 text-rose-800" },
  undecided: { label: "Undecided", className: "bg-amber-100 text-amber-800" },
};

export function VoterRevisitTab({ api, units }: { api: ApiFn; units: VoterUnit[] | null }) {
  const [area, setArea] = useState<VoterUnit | null>(null);
  const [page, setPage] = useState(1);
  const { data, error, isLoading } = useLoad<{ items: RevisitHouse[]; hasMore: boolean }>(
    api,
    `/voters/revisit${buildQuery({ orgUnitId: area?.id, page })}`,
  );

  function choose(unit: VoterUnit | null) {
    setArea(unit);
    setPage(1);
  }

  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-slate-600">
        Homes that are undecided, or where the family is split. The home that has waited longest comes first.
      </p>
      <AreaPicker units={units} value={area} onChange={choose} />
      {error ? <LoadError message={error} /> : null}
      {!data && isLoading ? <Loading /> : null}
      {data && data.items.length === 0 ? (
        <EmptyState title="No homes to visit again" message="Homes appear here when workers mark voters or fill in surveys." />
      ) : null}
      {data && data.items.length > 0 ? (
        <section className={`overflow-x-auto rounded-2xl border border-slate-200 bg-white ${isLoading ? "opacity-60" : ""}`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-bold text-slate-600">
                <th className="px-4 py-3">Home</th>
                <th className="px-4 py-3">Booth</th>
                <th className="px-4 py-3">Why</th>
                <th className="px-4 py-3">Support / Neutral / Opposed</th>
                <th className="px-4 py-3">Last visit</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((h) => (
                <tr key={h.key} className="border-b border-slate-100 last:border-b-0">
                  <td className="px-4 py-3">
                    <span className="font-bold text-slate-900">{h.name}</span>
                    {h.houseNo ? <span className="block text-slate-500">House {h.houseNo}</span> : null}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{h.boothName}</td>
                  <td className="px-4 py-3">
                    <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${REASON[h.reason].className}`}>
                      {REASON[h.reason].label}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-semibold tabular-nums text-slate-700">
                    {h.green} / {h.yellow} / {h.red}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{h.lastVisitAt ? formatDate(h.lastVisitAt) : "Never"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {data && (page > 1 || data.hasMore) ? (
        <div className="flex items-center gap-3 text-sm font-semibold">
          <PageButton onClick={() => setPage(page - 1)} disabled={isLoading || page <= 1} label="← Prev" />
          <span>Page {page}</span>
          <PageButton onClick={() => setPage(page + 1)} disabled={isLoading || !data.hasMore} label="Next →" />
        </div>
      ) : null}
    </div>
  );
}

function PageButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
    >
      {label}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Survey check                                                        */
/* ------------------------------------------------------------------ */

type CheckKind = "too_fast" | "same_place" | "far_away" | "same_phone" | "mostly_blank";

interface CheckResult {
  days: number;
  checkedSurveys: number;
  checkedWorkers: number;
  isPartial: boolean;
  workers: Array<{
    workerId: string;
    name: string;
    unitName: string;
    surveys: number;
    flags: Array<{ kind: CheckKind; severity: "high" | "medium"; value: number; surveys: number; examples: string[] }>;
  }>;
}

const FLAG_TEXT: Record<CheckKind, (value: number) => string> = {
  too_fast: (n) => `${n} homes surveyed within one hour`,
  same_place: (n) => `${n} homes recorded at the same spot (this can be normal in flats)`,
  same_phone: (n) => `One phone number given for ${n} homes`,
  far_away: (n) => (n > 0 ? `Surveyed up to ${n} km away from the rest of the booth` : "Location is outside India"),
  mostly_blank: (n) => `${n} surveys left mostly empty`,
};

const PERIODS = [7, 30, 90, 365];

export function SurveyChecksTab({ api, units }: { api: ApiFn; units: VoterUnit[] | null }) {
  const [area, setArea] = useState<VoterUnit | null>(null);
  const [days, setDays] = useState(30);
  const { data, error, isLoading } = useLoad<CheckResult>(
    api,
    `/voters/survey-checks${buildQuery({ orgUnitId: area?.id, days })}`,
  );

  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-slate-600">
        Surveys that look unusual. This is a reason to call and ask, not proof of cheating. No points are taken away
        automatically.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <AreaPicker units={units} value={area} onChange={setArea} />
        <select
          aria-label="Period"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700"
        >
          {PERIODS.map((d) => (
            <option key={d} value={d}>
              Last {d} days
            </option>
          ))}
        </select>
      </div>
      {error ? <LoadError message={error} /> : null}
      {!data && isLoading ? <Loading /> : null}
      {data ? (
        <div className={`space-y-3 ${isLoading ? "opacity-60" : ""}`}>
          <p className="text-sm font-semibold text-slate-700">
            Checked {data.checkedSurveys.toLocaleString("en-IN")} surveys by {data.checkedWorkers.toLocaleString("en-IN")} workers.
            {data.isPartial ? " Only the newest surveys were checked. Choose a smaller area to check them all." : ""}
          </p>
          {data.workers.length === 0 ? (
            <EmptyState title="Nothing unusual found" />
          ) : (
            data.workers.map((w) => (
              <article key={w.workerId} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    {w.name} <span className="font-medium text-slate-500">{w.unitName}</span>
                  </h3>
                  <span className="text-sm text-slate-500">{w.surveys} surveys</span>
                </div>
                <ul className="mt-3 space-y-2">
                  {w.flags.map((f) => (
                    <li key={f.kind} className="flex gap-3 text-sm">
                      <span
                        className={`h-fit shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          f.severity === "high" ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {f.severity === "high" ? "Check first" : "Check"}
                      </span>
                      <span>
                        <span className="font-semibold text-slate-800">{FLAG_TEXT[f.kind](f.value)}</span>
                        <span className="block text-slate-500">For example: {f.examples.join(", ")}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </article>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
