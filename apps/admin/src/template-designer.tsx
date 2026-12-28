"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_TEMPLATE, POSTER_SIZES, resizeTemplate, TEMPLATE_PRESETS, type RenderTemplate, type TemplateShape, type TemplateZone } from "@pw/shared";
import { useAdmin } from "./admin-auth";
import { LoadError } from "./load-error";
import { EmptyState, SectionHeader, SkeletonRow, useToast } from "./ui";
import { SAMPLE_PEOPLE } from "./template-maker/pictures";
import { LeaderPhotoCard } from "./template-maker/leader-photo";
import { PosterCanvas } from "./template-maker/poster-canvas";
import { Properties, smallButton } from "./template-maker/properties";
import { Stage } from "./template-maker/stage";
import { useDesign, type Design } from "./template-maker/use-design";
import { ADDABLE, clamp, KIND_LABEL, newZone, newZoneId, SINGLE_KINDS, WORDS_KINDS } from "./template-maker/zones";

const SIZES = [
  { label: "Story, reel, status (9:16)", w: 1080, h: 1920 },
  { label: "Post (4:5)", w: 1080, h: 1350 },
  { label: "Square (1:1)", w: 1080, h: 1080 },
  { label: "Wide video (16:9)", w: 1920, h: 1080 },
];

const NUDGE = 0.002;
const BIG_NUDGE = 0.02;
const MAX_ZONES = 40;
const MAX_PICTURE_MB = 8;

const toDesign = (name: string, from: TemplateShape): Design => ({
  name,
  canvasWidth: from.canvasWidth,
  canvasHeight: from.canvasHeight,
  zones: from.zones,
});
const START_DESIGN = toDesign("New design", DEFAULT_TEMPLATE);

export function TemplateDesigner() {
  const { api, uploadFile } = useAdmin();
  const { toast } = useToast();
  const editor = useDesign(START_DESIGN);
  const { design, change, patchZone, undo, redo, open } = editor;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saved, setSaved] = useState<Design>(START_DESIGN);
  const [shelfSize, setShelfSize] = useState(POSTER_SIZES[0]!);
  const [sampleId, setSampleId] = useState(SAMPLE_PEOPLE[0]!.id);
  const [background, setBackground] = useState<string>();
  const [busy, setBusy] = useState<"save" | "picture" | null>(null);
  const [templates, setTemplates] = useState<RenderTemplate[] | null>(null);
  const [listError, setListError] = useState<string>();
  /** The design before its size was changed, so trying sizes never shrinks it for good. */
  const beforeResize = useRef<{ original: Design; resized: Design } | null>(null);
  const backgroundInput = useRef<HTMLInputElement>(null);
  const pictureInput = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLElement>(null);

  const sample = useMemo(() => SAMPLE_PEOPLE.find((s) => s.id === sampleId)!.person, [sampleId]);
  const selected = design.zones.find((z) => z.id === selectedId) ?? null;
  const isChanged = design !== saved;

  const readyDesigns = useMemo(
    () => TEMPLATE_PRESETS.map((p) => ({ template: resizeTemplate(p, shelfSize), name: p.name })),
    [shelfSize],
  );

  const loadTemplates = useCallback(async () => {
    setListError(undefined);
    try {
      setTemplates(await api<RenderTemplate[]>("/templates"));
    } catch (e) {
      setTemplates([]);
      setListError((e as Error).message);
    }
  }, [api]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  useEffect(() => () => {
    if (background) URL.revokeObjectURL(background);
  }, [background]);

  useEffect(() => {
    if (!isChanged) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isChanged]);

  function openDesign(next: Design, id: string | null) {
    if (isChanged && !confirm("Your changes are not saved. Open another design anyway?")) return;
    open(next);
    setSaved(next);
    setEditingId(id);
    setSelectedId(null);
    top.current?.scrollIntoView({ behavior: "smooth" });
  }

  const addZone = (kind: (typeof ADDABLE)[number]) => {
    if (design.zones.length >= MAX_ZONES) return toast(`A design can have ${MAX_ZONES} parts at most.`, "error");
    const zone = newZone(kind, design.canvasWidth / design.canvasHeight);
    change((d) => ({ ...d, zones: [...d.zones, zone] }));
    setSelectedId(zone.id);
  };

  const removeZone = (id: string) => {
    change((d) => ({ ...d, zones: d.zones.filter((z) => z.id !== id) }));
    setSelectedId(null);
  };

  const duplicate = (zone: TemplateZone) => {
    if (SINGLE_KINDS.has(zone.kind) || design.zones.length >= MAX_ZONES) return;
    const copy = { ...zone, id: newZoneId(), x: clamp(zone.x + 0.03, 0, 1 - zone.w), y: clamp(zone.y + 0.03, 0, 1 - zone.h) };
    change((d) => ({ ...d, zones: [...d.zones, copy] }));
    setSelectedId(copy.id);
  };

  /** +1 brings a part in front of the next one, -1 sends it behind. */
  const reorder = (id: string, step: 1 | -1) =>
    change((d) => {
      const from = d.zones.findIndex((z) => z.id === id);
      const zone = d.zones[from];
      const to = from + step;
      if (!zone || to < 0 || to >= d.zones.length) return d;
      const rest = d.zones.filter((z) => z.id !== id);
      return { ...d, zones: [...rest.slice(0, to), zone, ...rest.slice(to)] };
    });

  function onKeyDown(e: React.KeyboardEvent) {
    const isTyping = (e.target as HTMLElement).closest("input,textarea,select");
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !isTyping && (key === "z" || key === "y")) {
      e.preventDefault();
      if (key === "y" || e.shiftKey) redo();
      else undo();
      return;
    }
    if (!selected || isTyping) return;
    if ((e.ctrlKey || e.metaKey) && key === "d") {
      e.preventDefault();
      duplicate(selected);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      removeZone(selected.id);
    } else if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      const step = e.shiftKey ? BIG_NUDGE : NUDGE;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      patchZone(selected.id, { x: clamp(selected.x + dx, 0, 1 - selected.w), y: clamp(selected.y + dy, 0, 1 - selected.h) }, "nudge");
    }
  }

  function chooseBackground(file?: File) {
    if (file) setBackground(URL.createObjectURL(file));
  }

  async function choosePicture(file?: File) {
    if (!file || !selected) return;
    if (file.size > MAX_PICTURE_MB * 1024 * 1024) return toast(`Choose a picture under ${MAX_PICTURE_MB} MB.`, "error");
    const zoneId = selected.id;
    setBusy("picture");
    try {
      const { key, url } = await uploadFile(file);
      patchZone(zoneId, { imageKey: key, imageUrl: url });
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function save(asCopy: boolean) {
    const name = design.name.trim();
    if (!name) return toast("Give the design a name.", "error");
    if (design.zones.length === 0) return toast("Add at least one part first.", "error");
    if (design.zones.some((z) => z.kind === "image" && !z.imageKey)) return toast("One picture part is empty. Choose a picture or remove it.", "error");
    if (design.zones.some((z) => WORDS_KINDS.has(z.kind) && !z.text?.trim())) return toast("One text part is empty. Write something or remove it.", "error");
    const id = asCopy ? null : editingId;
    const finalName = asCopy ? `${name.slice(0, 75)} copy` : name;
    const next: Design = { ...design, name: finalName };
    setBusy("save");
    try {
      const result = await api<RenderTemplate>(id ? `/templates/${id}` : "/templates", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(next),
      });
      open(next);
      setSaved(next);
      setEditingId(result.id);
      toast(`Saved "${finalName}".`, "success");
      await loadTemplates();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function removeTemplate(t: RenderTemplate) {
    if (!confirm(`Delete the design "${t.name}"? Posts that use it go back to the standard banner.`)) return;
    try {
      const { postsChanged } = await api<{ postsChanged: number }>(`/templates/${t.id}`, { method: "DELETE" });
      toast(postsChanged ? `Deleted. ${postsChanged} post(s) now use the standard banner.` : "Deleted.", "success");
      if (editingId === t.id) setEditingId(null);
      await loadTemplates();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  const sizeIndex = SIZES.findIndex((s) => s.w === design.canvasWidth && s.h === design.canvasHeight);
  const input = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-saffron focus:ring-2 focus:ring-saffron/30";

  return (
    <div className="space-y-8" onKeyDown={onKeyDown}>
      <LeaderPhotoCard />
      <section ref={top} className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex flex-wrap items-end gap-3">
          <label className="flex min-w-52 flex-1 flex-col gap-1">
            <span className="text-xs font-semibold text-slate-600">Design name</span>
            <input className={input} maxLength={80} value={design.name} onChange={(e) => change((d) => ({ ...d, name: e.target.value }), "name")} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-slate-600">Size</span>
            <select
              className={input}
              value={sizeIndex}
              onChange={(e) => {
                const size = SIZES[Number(e.target.value)];
                if (!size) return;
                const original = beforeResize.current?.resized === design ? beforeResize.current.original : design;
                const resized = resizeTemplate(original, { canvasWidth: size.w, canvasHeight: size.h });
                beforeResize.current = { original, resized };
                change(() => resized);
              }}
            >
              {sizeIndex < 0 ? <option value={-1}>{design.canvasWidth}×{design.canvasHeight}</option> : null}
              {SIZES.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            <button type="button" className={smallButton} disabled={!editor.canUndo} onClick={undo}>Undo</button>
            <button type="button" className={smallButton} disabled={!editor.canRedo} onClick={redo}>Redo</button>
          </div>
          <div className="flex gap-2">
            {editingId ? <button type="button" className={smallButton} disabled={busy !== null} onClick={() => void save(true)}>Save as copy</button> : null}
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void save(false)}
              className="rounded-lg bg-navy px-5 py-2 text-sm font-bold text-white transition hover:brightness-125 disabled:opacity-50"
            >
              {busy === "save" ? "Saving…" : editingId ? "Save changes" : "Save design"}
            </button>
          </div>
        </div>

        <div className="grid gap-6 xl:grid-cols-[13rem_minmax(0,1fr)_20rem]">
          <div className="space-y-6">
            <div>
              <h3 className="mb-2 text-sm font-bold text-slate-900">Add</h3>
              <div className="flex flex-wrap gap-2 xl:flex-col">
                {ADDABLE.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    className={`${smallButton} text-left`}
                    disabled={SINGLE_KINDS.has(kind) && design.zones.some((z) => z.kind === kind)}
                    onClick={() => addZone(kind)}
                  >
                    + {KIND_LABEL[kind]}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <h3 className="mb-2 text-sm font-bold text-slate-900">Parts, front to back</h3>
              <ol className="space-y-1">
                {[...design.zones].reverse().map((z) => (
                  <li key={z.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(z.id)}
                      aria-pressed={z.id === selectedId}
                      className={`w-full truncate rounded-lg px-3 py-1.5 text-left text-sm ${z.id === selectedId ? "bg-sky-100 font-bold text-navy" : "text-slate-700 hover:bg-slate-100"}`}
                    >
                      {z.text ? `“${z.text}”` : KIND_LABEL[z.kind]}
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          <div className="space-y-3">
            <Stage
              design={design}
              person={sample}
              backgroundUrl={background}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onPatch={patchZone}
              onSettle={editor.settle}
            />
            <div className="flex flex-wrap items-center justify-center gap-2">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                Test with
                <select className={input} value={sampleId} onChange={(e) => setSampleId(e.target.value)}>
                  {SAMPLE_PEOPLE.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </label>
              <button type="button" className={smallButton} onClick={() => backgroundInput.current?.click()}>Try on my poster</button>
              {background ? <button type="button" className={smallButton} onClick={() => setBackground(undefined)}>Remove poster</button> : null}
            </div>
            <p className="text-center text-xs text-slate-500">
              The coloured picture is only a sample. Drag to move, drag the blue dot to resize, arrow keys for small steps, Delete to remove.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            {selected ? (
              <>
                <div className="mb-4 flex flex-wrap gap-2">
                  <button type="button" className={smallButton} onClick={() => reorder(selected.id, 1)}>Forward</button>
                  <button type="button" className={smallButton} onClick={() => reorder(selected.id, -1)}>Back</button>
                  <button type="button" className={smallButton} onClick={() => patchZone(selected.id, { x: (1 - selected.w) / 2 })}>Centre</button>
                  {SINGLE_KINDS.has(selected.kind) ? null : <button type="button" className={smallButton} onClick={() => duplicate(selected)}>Copy</button>}
                  <button type="button" className="rounded-lg bg-rose-100 px-3 py-1.5 text-sm font-semibold text-rose-800 hover:bg-rose-200" onClick={() => removeZone(selected.id)}>Remove</button>
                </div>
                <Properties
                  zone={selected}
                  onPatch={(patch, tag) => patchZone(selected.id, patch, tag)}
                  onSettle={editor.settle}
                  onPickImage={() => pictureInput.current?.click()}
                  uploading={busy === "picture"}
                />
              </>
            ) : (
              <p className="text-sm text-slate-600">Click a part of the picture to change it, or add a new one.</p>
            )}
          </div>
        </div>

        <input ref={backgroundInput} type="file" accept="image/*" hidden onChange={(e) => { chooseBackground(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={pictureInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void choosePicture(e.target.files?.[0]); e.target.value = ""; }} />
      </section>

      <section>
        <SectionHeader title="Start from a ready design" />
        <div role="group" aria-label="Size" className="mb-4 flex flex-wrap gap-2">
          {POSTER_SIZES.map((size) => (
            <button
              key={size.id}
              type="button"
              aria-pressed={size === shelfSize}
              className={`${smallButton} ${size === shelfSize ? "!bg-navy !text-white" : ""}`}
              onClick={() => setShelfSize(size)}
            >
              {size.name}
            </button>
          ))}
        </div>
        <DesignShelf
          items={readyDesigns}
          actions={(item) => (
            <button type="button" className={smallButton} onClick={() => openDesign(toDesign(item.name, item.template), null)}>Use this</button>
          )}
        />
      </section>

      <section>
        <SectionHeader title="Saved designs" count={templates?.length} />
        {listError ? (
          <LoadError message={listError} onRetry={loadTemplates} />
        ) : templates === null ? (
          <SkeletonRow />
        ) : templates.length === 0 ? (
          <EmptyState title="No saved designs yet" message="Save one above. Then choose it when you create a post in Studio." />
        ) : (
          <DesignShelf
            items={templates.map((t) => ({ template: t, name: t.name }))}
            actions={(item) => (
              <>
                <button type="button" className={smallButton} onClick={() => openDesign(toDesign(item.name, item.template), item.template.id)}>Edit</button>
                <button type="button" className={smallButton} onClick={() => void removeTemplate({ ...item.template, name: item.name })}>Delete</button>
              </>
            )}
          />
        )}
      </section>
    </div>
  );
}

interface ShelfItem {
  template: TemplateShape & { id: string };
  name: string;
}

function DesignShelf({ items, actions }: { items: ShelfItem[]; actions: (item: ShelfItem) => React.ReactNode }) {
  return (
    <ul className="flex flex-wrap gap-5">
      {items.map((item) => (
        <li key={item.template.id} className="w-40">
          <div className="flex h-56 items-end justify-center">
            <PosterCanvas template={item.template} person={SAMPLE_PEOPLE[0]!.person} className="max-h-full max-w-full rounded-lg shadow ring-1 ring-slate-200" />
          </div>
          <div className="mt-2 truncate text-sm font-bold text-slate-900" title={item.name}>{item.name}</div>
          <div className="mt-1.5 flex gap-2">{actions(item)}</div>
        </li>
      ))}
    </ul>
  );
}
