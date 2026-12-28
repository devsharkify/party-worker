"use client";
/** Voters section: printed voter slips (PDF) and Excel downloads. */
import { useState } from "react";
import { AreaPicker } from "./area-picker";
import { useToast } from "./ui";
import { buildQuery, type VoterUnit } from "./voters-shared";

type Download = (path: string, filename: string) => Promise<void>;

const SLIPS_PER_PAGE = 18;
const inputClass = "min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm";
const buttonClass =
  "min-h-11 rounded-lg bg-navy px-5 py-2 text-sm font-bold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40";

const fileName = (kind: string, area: string | undefined, ending: string) =>
  `${kind}-${(area ?? "all").replace(/[\\/:*?"<>|\s]+/g, "-")}.${ending}`;

export function VoterFilesTab({ download, units }: { download: Download; units: VoterUnit[] | null }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <SlipsCard download={download} units={units} />
      <ExcelCard download={download} units={units} />
    </div>
  );
}

function useSave(download: Download) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  async function save(key: string, path: string, filename: string) {
    setBusy(key);
    try {
      await download(path, filename);
      toast(`Saved ${filename}`, "success");
    } catch (e) {
      toast(`Download failed: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  }
  return { busy, save };
}

function SlipsCard({ download, units }: { download: Download; units: VoterUnit[] | null }) {
  const { busy, save } = useSave(download);
  const [area, setArea] = useState<VoterUnit | null>(null);
  const [pollDate, setPollDate] = useState("");
  const [pollHours, setPollHours] = useState("");
  const booth = area?.type === "booth" ? area : null;

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Voter slips to print</h2>
        <p className="mt-1 text-sm text-slate-600">
          One PDF for a booth, {SLIPS_PER_PAGE} slips on each A4 page, in Telugu and English. Slips are plain on
          purpose: election rules do not allow a party name or symbol on them.
        </p>
      </div>
      <AreaPicker units={units} value={area} onChange={setArea} />
      <div className="flex flex-wrap gap-3">
        <label className="text-sm font-semibold text-slate-600">
          Polling date (optional)
          <input
            className={`mt-1 block ${inputClass}`}
            value={pollDate}
            maxLength={40}
            onChange={(e) => setPollDate(e.target.value)}
            placeholder="30 Nov 2028"
          />
        </label>
        <label className="text-sm font-semibold text-slate-600">
          Polling time (optional)
          <input
            className={`mt-1 block ${inputClass}`}
            value={pollHours}
            maxLength={40}
            onChange={(e) => setPollHours(e.target.value)}
            placeholder="7 am to 6 pm"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          className={buttonClass}
          disabled={!booth || booth.voterCount === 0 || busy !== null}
          onClick={() =>
            booth &&
            void save(
              "slips",
              `/voters/slips${buildQuery({ boothId: booth.id, pollDate: pollDate.trim(), pollHours: pollHours.trim() })}`,
              fileName("voter-slips", booth.name, "pdf"),
            )
          }
        >
          {busy ? "Preparing…" : "Download slips"}
        </button>
        <span className="text-sm text-slate-500">
          {!booth
            ? "Choose a booth first."
            : booth.voterCount === 0
              ? "This booth has no voters yet."
              : `${booth.voterCount.toLocaleString("en-IN")} slips on ${Math.ceil(booth.voterCount / SLIPS_PER_PAGE)} pages`}
        </span>
      </div>
    </section>
  );
}

function ExcelCard({ download, units }: { download: Download; units: VoterUnit[] | null }) {
  const { busy, save } = useSave(download);
  const [area, setArea] = useState<VoterUnit | null>(null);
  const query = buildQuery({ orgUnitId: area?.id });

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Excel files</h2>
        <p className="mt-1 text-sm text-slate-600">
          These files hold people&apos;s personal details, so every download is recorded with your name under Access.
          Religion and caste are never included.
        </p>
      </div>
      <AreaPicker units={units} value={area} onChange={setArea} />
      <div className="flex flex-wrap gap-3">
        <button
          className={buttonClass}
          disabled={busy !== null}
          onClick={() => void save("voters", `/voters/export/voters${query}`, fileName("voters", area?.name, "xlsx"))}
        >
          {busy === "voters" ? "Preparing…" : "Voter list"}
        </button>
        <button
          className={buttonClass}
          disabled={busy !== null}
          onClick={() => void save("surveys", `/voters/export/surveys${query}`, fileName("surveys", area?.name, "xlsx"))}
        >
          {busy === "surveys" ? "Preparing…" : "House surveys"}
        </button>
      </div>
    </section>
  );
}
