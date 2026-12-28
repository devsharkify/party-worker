import type { TemplateZone } from "../schemas";
import type { RenderTemplate } from "../types";

/** What gets filled into a design for one worker. */
export interface PosterPerson {
  name: string;
  designation?: string | null;
  area: string;
  aiLabel: string;
  /** Headline of the post. The same for everyone, but it differs per post. */
  title?: string;
}

export type TemplateShape = Pick<RenderTemplate, "canvasWidth" | "canvasHeight" | "zones">;

export const LINE_HEIGHT = 1.3;
const MIN_FONT = 8;
const SHRINK_STEP = 0.94;

/** The "made with AI" label must cover at least this share of the picture (IT Rules). */
export const AI_LABEL_MIN_AREA = 0.07;

const AI_BAND: TemplateZone = {
  id: "ai-band",
  kind: "ai_label",
  x: 0, y: 1 - AI_LABEL_MIN_AREA, w: 1, h: AI_LABEL_MIN_AREA,
  rotation: 0,
  fontSize: 32,
  color: "#FFFFFF",
  align: "center",
  background: "#0000009E",
};

export function isAiLabelValid(zone: TemplateZone): boolean {
  // A tiny allowance: 0.07 is not exact in binary.
  return zone.w * zone.h >= AI_LABEL_MIN_AREA - 1e-6 && (zone.opacity ?? 1) >= 0.9;
}

/**
 * The zones to paint, in order. The AI label is always there, always large
 * enough, and always on top, whatever the design says. The window for the video
 * comes just below it: a phone can only lay the clip over the finished design.
 */
export function zonesToPaint(zones: readonly TemplateZone[]): TemplateZone[] {
  const label = zones.find((z) => z.kind === "ai_label" && isAiLabelValid(z));
  const media = zones.find((z) => z.kind === "media");
  return [
    ...zones.filter((z) => z.kind !== "ai_label" && z.kind !== "media"),
    ...(media ? [{ ...media, rotation: 0, opacity: 1 }] : []),
    label ?? AI_BAND,
  ];
}

export interface MediaWindow { x: number; y: number; w: number; h: number; radius: number }

/** The window for HQ's video, inside its border, in canvas pixels. Null: the video fills the design. */
export function mediaWindow({ zones, canvasWidth, canvasHeight }: TemplateShape): MediaWindow | null {
  const zone = zones.find((z) => z.kind === "media");
  if (!zone) return null;
  const w = zone.w * canvasWidth;
  const h = zone.h * canvasHeight;
  const border = zone.borderColor ? (zone.borderWidth ?? 0) : 0;
  const corner = (Math.min(w, h) / 2) * (zone.shape === "circle" ? 1 : (zone.radius ?? 0));
  return {
    x: zone.x * canvasWidth + border,
    y: zone.y * canvasHeight + border,
    w: Math.max(2, w - border * 2),
    h: Math.max(2, h - border * 2),
    radius: Math.max(0, corner - border),
  };
}

export function zoneText(zone: TemplateZone, person: PosterPerson): string {
  switch (zone.kind) {
    case "name": return person.name.trim();
    case "designation": return person.designation?.trim() ?? "";
    case "booth": return person.area.trim();
    case "ai_label": return person.aiLabel;
    case "title": return person.title?.trim() ?? "";
    case "text":
    case "subtitle": return zone.text?.trim() ?? "";
    default: return "";
  }
}

export interface FittedText {
  lines: string[];
  fontSize: number;
}

/** Largest size (up to `maxSize`) at which the whole text fits the box; words are never cut. */
export function fitText(
  text: string,
  boxWidth: number,
  boxHeight: number,
  maxSize: number,
  widthAt: (text: string, size: number) => number,
): FittedText {
  let size = maxSize;
  for (;;) {
    const lines = wrap(text, (line) => widthAt(line, size) <= boxWidth);
    const fits = lines.length * size * LINE_HEIGHT <= boxHeight + 1 && lines.every((l) => widthAt(l, size) <= boxWidth);
    if (fits || size <= MIN_FONT) return { lines, fontSize: size };
    size = Math.max(MIN_FONT, size * SHRINK_STEP);
  }
}

function wrap(text: string, fits: (line: string) => boolean): string[] {
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const last = lines[lines.length - 1];
      if (last !== undefined && fits(`${last} ${word}`)) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    return lines;
  });
}

/** Where a phone cannot measure text: a safe guess. Telugu vowel signs sit on the letter, so they add no width. */
export function guessTextWidth(text: string, size: number): number {
  const letters = text.replace(/\p{M}/gu, "");
  return [...letters].reduce((sum, ch) => sum + (ch.codePointAt(0)! > 0x2ff ? 0.78 : 0.56), 0) * size;
}

export interface CoverCrop { sx: number; sy: number; sw: number; sh: number }

/** Portraits are cropped mostly from the bottom, so a tall photo never loses the head. */
export const FACE_FOCUS = 0.15;

/** The part of a picture that fills a box without stretching it. `focusY`: 0 keeps the top, 1 the bottom. */
export function coverCrop(width: number, height: number, boxWidth: number, boxHeight: number, focusY = 0.5): CoverCrop {
  const scale = Math.max(boxWidth / width, boxHeight / height);
  const sw = boxWidth / scale;
  const sh = boxHeight / scale;
  return { sx: (width - sw) / 2, sy: (height - sh) * focusY, sw, sh };
}

/** Cropping away more than this share of HQ's picture would hide its message. */
export const MAX_CROP = 0.2;
/** A picture shown whole sits high up, clear of the banner at the bottom. */
export const WHOLE_PICTURE_TOP = 0.25;
/** How dark the filled copy behind it is. */
export const BACKDROP_SHADE = 0.6;

/**
 * How a picture is placed when it fills its space, and when it is shown whole.
 * `cropSides`/`cropHeight`: the most that may be cut off a wide / a tall one.
 * `top`/`focus`: 0 = top, 1 = bottom.
 */
export interface MediaFit { cropSides: number; cropHeight: number; top: number; focus: number }
export const FULL_FIT: MediaFit = { cropSides: MAX_CROP, cropHeight: MAX_CROP, top: WHOLE_PICTURE_TOP, focus: 0.5 };
/** In a window: a clip filmed upright fills it, keeping the faces; a wide one is shown whole in the middle. */
export const WINDOW_FIT: MediaFit = { cropSides: MAX_CROP, cropHeight: 0.48, top: 0.5, focus: 0.3 };

/** Where to put HQ's picture when filling the space would crop too much of it. Null: just fill. */
export function wholePictureBox(width: number, height: number, boxWidth: number, boxHeight: number, { cropSides, cropHeight, top }: MediaFit = FULL_FIT) {
  const maxCrop = width / height > boxWidth / boxHeight ? cropSides : cropHeight;
  const crop = coverCrop(width, height, boxWidth, boxHeight);
  if ((crop.sw * crop.sh) / (width * height) >= 1 - maxCrop) return null;
  const scale = Math.min(boxWidth / width, boxHeight / height);
  const w = width * scale;
  const h = height * scale;
  return { x: (boxWidth - w) / 2, y: (boxHeight - h) * top, w, h };
}

/** Corners of a box with a slanted top and bottom, in drawing order. */
export function slantedCorners(w: number, h: number, slant: number): [number, number][] {
  return [[0, h * slant], [w, 0], [w, h * (1 - slant)], [0, h]];
}

const RAY_COUNT = 13;

/** Triangles fanning out from the bottom middle of a box; the caller clips them to the box. */
export function rayTriangles(w: number, h: number): [number, number][][] {
  const reach = w + h;
  const slice = Math.PI / (RAY_COUNT * 2 - 1);
  const point = (angle: number): [number, number] => [w / 2 - Math.cos(angle) * reach, h - Math.sin(angle) * reach];
  return Array.from({ length: RAY_COUNT }, (_, i) => [[w / 2, h], point(slice * i * 2), point(slice * (i * 2 + 1))]);
}
