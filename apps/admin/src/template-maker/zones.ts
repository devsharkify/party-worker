import { AI_LABEL_MIN_AREA, type TemplateZone } from "@pw/shared";

export type ZoneKind = TemplateZone["kind"];

export const KIND_LABEL: Record<ZoneKind, string> = {
  leader: "Party leader's photo",
  photo: "Worker's photo",
  name: "Worker's name",
  designation: "Designation",
  booth: "Area / booth",
  media: "Window for the video",
  title: "Headline of the post",
  text: "Your own words",
  subtitle: "Subtitle",
  image: "Picture or frame",
  box: "Colour box",
  logo: "TRS logo",
  ai_label: "AI label",
};

export const TEXT_KINDS: ReadonlySet<ZoneKind> = new Set(["name", "designation", "booth", "title", "text", "subtitle", "ai_label"]);
export const WORDS_KINDS: ReadonlySet<ZoneKind> = new Set(["text", "subtitle"]);
/** Only one of each makes sense; the rest can be added many times. */
export const SINGLE_KINDS: ReadonlySet<ZoneKind> = new Set(["ai_label", "media"]);

type Start = Partial<TemplateZone> & Pick<TemplateZone, "x" | "y" | "w" | "h">;

const START: Record<Exclude<ZoneKind, "subtitle">, Start> = {
  leader: { x: 0.5, y: 0.6, w: 0.5, h: 0.256 },
  photo: { x: 0.35, y: 0.55, w: 0.3, h: 0.17, shape: "circle", borderColor: "#FFFFFF", borderWidth: 8 },
  name: { x: 0.1, y: 0.73, w: 0.8, h: 0.055, fontSize: 72, color: "#FFFFFF", align: "center", bold: true, shadow: true },
  designation: { x: 0.15, y: 0.79, w: 0.7, h: 0.035, fontSize: 44, color: "#FFD54A", align: "center", bold: true },
  booth: { x: 0.15, y: 0.83, w: 0.7, h: 0.035, fontSize: 42, color: "#FFFFFF", align: "center" },
  text: { x: 0.1, y: 0.08, w: 0.8, h: 0.08, fontSize: 72, color: "#0B1F3A", align: "center", bold: true, text: "Your words here" },
  title: { x: 0.06, y: 0.08, w: 0.88, h: 0.165, fontSize: 84, color: "#FFFFFF", firstLineColor: "#FFD21F", align: "center", bold: true, shadow: true },
  media: { x: 0.08, y: 0.262, w: 0.84, h: 0.515, radius: 0.11, borderColor: "#FFFFFF", borderWidth: 10 },
  image: { x: 0.25, y: 0.2, w: 0.5, h: 0.28, contain: true },
  box: { x: 0, y: 0.7, w: 1, h: 0.2, background: "#0B1F3A" },
  logo: { x: 0.8, y: 0.03, w: 0.15, h: 0.084, shape: "circle" },
  ai_label: { x: 0, y: 0, w: 1, h: AI_LABEL_MIN_AREA, fontSize: 32, color: "#FFFFFF", align: "center", background: "#0000009E" },
};

export const ADDABLE = Object.keys(START) as (keyof typeof START)[];

export function newZone(kind: keyof typeof START, canvasRatio: number): TemplateZone {
  const start = START[kind];
  // START is written for tall 9:16 pictures; keep round things round on other sizes.
  const isSquareish = kind === "photo" || kind === "logo" || kind === "leader";
  const h = isSquareish ? Math.min(0.9, start.w * canvasRatio) : start.h;
  return { rotation: 0, ...start, id: newZoneId(), kind, h, y: Math.min(start.y, 1 - h) };
}

export function newZoneId(): string {
  return `z${crypto.getRandomValues(new Uint32Array(2)).join("")}`;
}

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

const SNAP = 0.012;
export interface Guides { x: number | null; y: number | null }

/** Pull a moved zone to the edges, the middle, or another zone's edges when it is close. */
export function snapMove(zone: TemplateZone, others: readonly TemplateZone[]): { x: number; y: number; guides: Guides } {
  const axis = (pos: number, size: number, targets: number[]) => {
    let best = { pos, guide: null as number | null, gap: SNAP };
    for (const target of targets) {
      for (const offset of [0, size / 2, size]) {
        const gap = Math.abs(pos + offset - target);
        if (gap < best.gap) best = { pos: target - offset, guide: target, gap };
      }
    }
    return best;
  };
  const x = axis(zone.x, zone.w, [0, 0.5, 1, ...others.flatMap((z) => [z.x, z.x + z.w / 2, z.x + z.w])]);
  const y = axis(zone.y, zone.h, [0, 0.5, 1, ...others.flatMap((z) => [z.y, z.y + z.h / 2, z.y + z.h])]);
  return {
    x: clamp(x.pos, 0, 1 - zone.w),
    y: clamp(y.pos, 0, 1 - zone.h),
    guides: { x: x.guide, y: y.guide },
  };
}
