"use client";
import { useState } from "react";
import { createElectionSchema, type ElectionKind } from "@pw/shared";
import { useAdmin } from "./admin-auth";
import { AreaPicker } from "./area-picker";
import { KIND_LABEL, type AdminElection } from "./elections-section";
import { useToast } from "./ui";
import type { VoterUnit } from "./voters-shared";

const INPUT = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-saffron focus:ring-2 focus:ring-saffron/30";

export function ElectionForm({ election, units, onClose, onSaved }: {
  election: AdminElection | null;
  units: VoterUnit[] | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { api } = useAdmin();
  const { toast } = useToast();
  const [kind, setKind] = useState<ElectionKind>(election?.kind ?? "assembly_bypoll");
  const [text, setText] = useState({
    title: election?.title ?? "",
    titleTe: election?.titleTe ?? "",
    candidateName: election?.candidateName ?? "",
    candidateNameTe: election?.candidateNameTe ?? "",
    pollDate: election?.pollDate ?? "",
    pollHours: election?.pollHours ?? "",
    note: election?.note ?? "",
    noteTe: election?.noteTe ?? "",
  });
  const [areas, setAreas] = useState(election?.areas ?? []);
  const [picked, setPicked] = useState<VoterUnit | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const set = (key: keyof typeof text) => (e: { target: { value: string } }) => setText((old) => ({ ...old, [key]: e.target.value }));

  function addArea() {
    if (picked && !areas.some((a) => a.id === picked.id)) setAreas([...areas, { id: picked.id, name: picked.name }]);
    setPicked(null);
  }

  async function save() {
    // An area chosen in the boxes but not yet added is what the person meant.
    const all = picked && !areas.some((a) => a.id === picked.id) ? [...areas, { id: picked.id, name: picked.name }] : areas;
    const input = createElectionSchema.safeParse({ ...text, kind, pollDate: text.pollDate || null, orgUnitIds: all.map((a) => a.id) });
    if (!input.success) {
      const field = input.error.issues[0]?.path[0];
      toast(field === "title" ? "Write a name for this election." : field === "orgUnitIds" ? "Choose at least one area." : "Check the date and the text.", "error");
      return;
    }
    setIsSaving(true);
    try {
      await api(election ? `/elections/${election.id}` : "/elections", { method: election ? "PATCH" : "POST", body: JSON.stringify(input.data) });
      toast("Saved.", "success");
      onSaved();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
    >
      <h3 className="text-lg font-bold text-navy">{election ? "Edit election" : "Add election"}</h3>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Type">
          <select className={INPUT} value={kind} onChange={(e) => setKind(e.target.value as ElectionKind)}>
            {(Object.keys(KIND_LABEL) as ElectionKind[]).map((k) => (
              <option key={k} value={k}>{KIND_LABEL[k]}</option>
            ))}
          </select>
        </Field>
        <Field label="Polling date (leave empty until it is announced)">
          <input type="date" className={INPUT} value={text.pollDate} onChange={set("pollDate")} />
        </Field>
        <Field label="Name"><input className={INPUT} maxLength={120} value={text.title} onChange={set("title")} placeholder="Khairatabad by-election" /></Field>
        <Field label="Name in Telugu"><input className={INPUT} maxLength={120} value={text.titleTe} onChange={set("titleTe")} placeholder="ఖైరతాబాద్ ఉప ఎన్నిక" /></Field>
        <Field label="Our candidate"><input className={INPUT} maxLength={120} value={text.candidateName} onChange={set("candidateName")} /></Field>
        <Field label="Our candidate in Telugu"><input className={INPUT} maxLength={120} value={text.candidateNameTe} onChange={set("candidateNameTe")} /></Field>
        <Field label="Polling hours"><input className={INPUT} maxLength={60} value={text.pollHours} onChange={set("pollHours")} placeholder="7 am to 6 pm" /></Field>
        <span className="hidden md:block" />
        <Field label="Message to workers"><textarea className={INPUT} rows={3} maxLength={600} value={text.note} onChange={set("note")} /></Field>
        <Field label="Message in Telugu"><textarea className={INPUT} rows={3} maxLength={600} value={text.noteTe} onChange={set("noteTe")} /></Field>
      </div>
      <div className="space-y-2">
        <div className="text-sm font-semibold text-slate-600">Areas</div>
        {areas.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {areas.map((a) => (
              <button type="button" key={a.id} onClick={() => setAreas(areas.filter((x) => x.id !== a.id))} aria-label={`Remove ${a.name}`} className="min-h-9 rounded-lg bg-slate-100 px-3 text-sm font-semibold text-navy hover:bg-slate-200">
                {a.name} ✕
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <AreaPicker units={units} value={picked} onChange={setPicked} />
          <button type="button" disabled={!picked} onClick={addArea} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-navy disabled:opacity-50">
            Add this area
          </button>
        </div>
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={isSaving} className="min-h-11 rounded-lg bg-navy px-6 font-bold text-white disabled:opacity-60">{isSaving ? "Saving…" : "Save"}</button>
        <button type="button" onClick={onClose} className="min-h-11 rounded-lg px-4 font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-semibold text-slate-600">{label}</span>
      {children}
    </label>
  );
}
