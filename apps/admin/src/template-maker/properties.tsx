"use client";
import { isAiLabelValid, type TemplateZone } from "@pw/shared";
import { clamp, KIND_LABEL, TEXT_KINDS, WORDS_KINDS } from "./zones";

type Patch = (patch: Partial<TemplateZone>, tag?: string) => void;

const field = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-saffron focus:ring-2 focus:ring-saffron/30";
const caption = "text-xs font-semibold text-slate-600";
export const smallButton = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 transition hover:border-navy hover:text-navy disabled:opacity-40";

export function Properties({ zone, onPatch, onSettle, onPickImage, uploading }: {
  zone: TemplateZone;
  onPatch: Patch;
  onSettle: () => void;
  onPickImage: () => void;
  uploading: boolean;
}) {
  const isText = TEXT_KINDS.has(zone.kind);
  const isPicture = zone.kind === "photo" || zone.kind === "leader" || zone.kind === "logo" || zone.kind === "image";
  return (
    <div className="space-y-4" onBlur={onSettle}>
      <h3 className="font-bold text-slate-900">{KIND_LABEL[zone.kind]}</h3>

      {zone.kind === "ai_label" && !isAiLabelValid(zone) ? (
        <p className="rounded-lg bg-amber-100 p-2 text-sm text-amber-900">
          Too small. The law asks for 7% of the picture, so the standard label at the bottom is used instead. Make this one bigger.
        </p>
      ) : null}

      {WORDS_KINDS.has(zone.kind) ? (
        <label className="flex flex-col gap-1">
          <span className={caption}>Words (Telugu or English)</span>
          <textarea className={field} rows={2} maxLength={200} value={zone.text ?? ""} onChange={(e) => onPatch({ text: e.target.value }, "text")} />
        </label>
      ) : null}

      {zone.kind === "media" ? (
        <p className="text-xs text-slate-500">Your video or picture is shown here instead of behind the whole design. It always lies in front of the other parts.</p>
      ) : null}
      {zone.kind === "title" ? <p className="text-xs text-slate-500">Filled in by itself with the title you give each post.</p> : null}

      {zone.kind === "image" ? (
        <div className="space-y-2">
          <button type="button" className={smallButton} onClick={onPickImage} disabled={uploading}>
            {uploading ? "Sending picture…" : zone.imageKey ? "Change picture" : "Choose picture"}
          </button>
          <p className="text-xs text-slate-500">Use a PNG with a see-through middle to make a frame.</p>
        </div>
      ) : null}

      {isText ? (
        <div className="grid grid-cols-2 gap-3">
          <NumberBox label="Largest text size" value={zone.fontSize ?? 40} min={8} max={400} onChange={(fontSize) => onPatch({ fontSize }, "fontSize")} />
          <label className="flex flex-col gap-1">
            <span className={caption}>Line up</span>
            <select className={field} value={zone.align ?? "center"} onChange={(e) => onPatch({ align: e.target.value as TemplateZone["align"] })}>
              <option value="left">Left</option>
              <option value="center">Middle</option>
              <option value="right">Right</option>
            </select>
          </label>
          <ColorBox label="Text colour" value={zone.color ?? "#0B1F3A"} onChange={(color) => onPatch({ color }, "color")} />
          <div className="flex flex-col justify-end gap-1.5">
            <Check label="Bold" checked={!!zone.bold} onChange={(bold) => onPatch({ bold })} />
            <Check label="Shadow" checked={!!zone.shadow} onChange={(shadow) => onPatch({ shadow })} />
          </div>
        </div>
      ) : null}

      {isText ? (
        <div className="grid grid-cols-2 gap-3">
          <OptionalColor label="First line colour" value={zone.firstLineColor} fallback="#FFD21F" onChange={(firstLineColor) => onPatch({ firstLineColor }, "firstLineColor")} />
          <OptionalColor
            label="Letter outline"
            value={zone.strokeColor}
            fallback="#07102E"
            onChange={(strokeColor) => onPatch({ strokeColor, strokeWidth: strokeColor ? (zone.strokeWidth || 10) : 0 }, "stroke")}
          />
          {zone.strokeColor ? (
            <NumberBox label="Outline thickness" value={zone.strokeWidth ?? 0} min={0} max={40} onChange={(strokeWidth) => onPatch({ strokeWidth }, "strokeWidth")} />
          ) : null}
        </div>
      ) : null}

      {isPicture ? (
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <Check label="Round" checked={zone.shape === "circle"} onChange={(on) => onPatch({ shape: on ? "circle" : "rect" })} />
          <Check label="Show the whole picture" checked={!!zone.contain} onChange={(contain) => onPatch({ contain })} />
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-4">
        {zone.kind === "media" ? null : (
          <OptionalColor
            label={zone.kind === "box" ? "Box colour" : "Background"}
            value={zone.background}
            fallback="#0B1F3A"
            onChange={(background) => onPatch({ background }, "background")}
          />
        )}
        <OptionalColor
          label="Border"
          value={zone.borderColor}
          fallback="#F5B301"
          onChange={(borderColor) => onPatch({ borderColor, borderWidth: borderColor ? (zone.borderWidth || 8) : 0 }, "border")}
        />
        {zone.background && !zone.fade ? (
          <>
            <OptionalColor label="Second colour" value={zone.backgroundTo} fallback="#283F86" onChange={(backgroundTo) => onPatch({ backgroundTo }, "backgroundTo")} />
            <Check label="Sun rays" checked={!!zone.rays} onChange={(on) => onPatch({ rays: on ? "#FFFFFF33" : undefined })} />
          </>
        ) : null}
        {zone.background ? <Check label="Fade in from the top" checked={!!zone.fade} onChange={(fade) => onPatch({ fade })} /> : null}
        {zone.borderColor ? (
          <NumberBox label="Border thickness" value={zone.borderWidth ?? 0} min={0} max={60} onChange={(borderWidth) => onPatch({ borderWidth }, "borderWidth")} />
        ) : null}
      </div>

      <div className="space-y-3 border-t border-slate-200 pt-4">
        {zone.kind === "box" ? (
          <Slider label="Slant" value={Math.round((zone.slant ?? 0) * 100)} min={0} max={50} unit="%" onChange={(v) => onPatch({ slant: v / 100 }, "slant")} />
        ) : null}
        {zone.shape !== "circle" && !zone.slant ? (
          <Slider label="Round corners" value={Math.round((zone.radius ?? 0) * 100)} min={0} max={100} unit="%" onChange={(v) => onPatch({ radius: v / 100 }, "radius")} />
        ) : null}
        {zone.kind !== "ai_label" && zone.kind !== "media" ? (
          <Slider label="Strength" value={Math.round((zone.opacity ?? 1) * 100)} min={5} max={100} unit="%" onChange={(v) => onPatch({ opacity: v / 100 }, "opacity")} />
        ) : null}
        {zone.kind === "media" ? null : (
          <Slider label="Turn" value={zone.rotation} min={-180} max={180} unit="°" onChange={(rotation) => onPatch({ rotation }, "rotation")} />
        )}
      </div>

      <div className="grid grid-cols-4 gap-2 border-t border-slate-200 pt-4">
        <NumberBox label="Left %" value={Math.round(zone.x * 100)} min={0} max={100} onChange={(v) => onPatch({ x: clamp(v / 100, 0, 1 - zone.w) }, "x")} />
        <NumberBox label="Top %" value={Math.round(zone.y * 100)} min={0} max={100} onChange={(v) => onPatch({ y: clamp(v / 100, 0, 1 - zone.h) }, "y")} />
        <NumberBox label="Width %" value={Math.round(zone.w * 100)} min={2} max={100} onChange={(v) => onPatch({ w: clamp(v / 100, 0.02, 1 - zone.x) }, "w")} />
        <NumberBox label="Height %" value={Math.round(zone.h * 100)} min={1} max={100} onChange={(v) => onPatch({ h: clamp(v / 100, 0.01, 1 - zone.y) }, "h")} />
      </div>
    </div>
  );
}

function NumberBox({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className={caption}>{label}</span>
      <input
        type="number"
        className={`${field} w-full`}
        value={value}
        min={min}
        max={max}
        onChange={(e) => e.target.value !== "" && onChange(clamp(Number(e.target.value), min, max))}
      />
    </label>
  );
}

function Slider({ label, value, min, max, unit, onChange }: { label: string; value: number; min: number; max: number; unit: string; onChange: (v: number) => void }) {
  return (
    <label className="grid grid-cols-[6rem_minmax(0,1fr)_2.75rem] items-center gap-3">
      <span className={caption}>{label}</span>
      <input type="range" className="w-full min-w-0 accent-navy" value={value} min={min} max={max} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="text-right text-xs tabular-nums text-slate-600">{value}{unit}</span>
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" className="h-4 w-4 accent-navy" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Colours may end in two extra letters for see-through ("#0000009E"); keep those when the colour changes. */
function ColorBox({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className={caption}>{label}</span>
      <input
        type="color"
        className="h-10 w-full cursor-pointer rounded-lg border border-slate-300 bg-white p-1"
        value={value.slice(0, 7).toLowerCase()}
        onChange={(e) => onChange(e.target.value.toUpperCase() + value.slice(7))}
      />
    </label>
  );
}

function OptionalColor({ label, value, fallback, onChange }: { label: string; value?: string; fallback: string; onChange: (v?: string) => void }) {
  return (
    <div className="space-y-1.5">
      <Check label={label} checked={!!value} onChange={(on) => onChange(on ? fallback : undefined)} />
      {value ? <ColorBox label={`${label} colour`.replace("colour colour", "colour")} value={value} onChange={onChange} /> : null}
    </div>
  );
}
