import type { TemplateZone } from "../schemas";
import { AI_LABEL_MIN_AREA, type TemplateShape } from "./layout";

export interface PosterSize {
  id: "reel" | "post" | "square";
  name: string;
  nameTe: string;
  canvasWidth: number;
  canvasHeight: number;
}

export const POSTER_SIZES: readonly PosterSize[] = [
  { id: "reel", name: "Reel, status", nameTe: "రీల్, స్టేటస్", canvasWidth: 1080, canvasHeight: 1920 },
  { id: "post", name: "Post", nameTe: "పోస్ట్", canvasWidth: 1080, canvasHeight: 1350 },
  { id: "square", name: "Square", nameTe: "చతురస్రం", canvasWidth: 1080, canvasHeight: 1080 },
];

/** Everything above this line is the design; the AI label sits below it. */
const LABEL_TOP = 1 - AI_LABEL_MIN_AREA;
/** How much a banner shrinks on a shorter picture: 0 = not at all, 1 = as much as the picture. */
const SHRINK = 0.7;
const MIN_FONT_SIZE = 8;
/** A part covering most of the height is a frame around the picture and stretches with it. */
const FRAME_HEIGHT = 0.6;

/** Pictures on the left or right shrink towards their own edge, others towards their middle. */
const side = ({ x, w }: TemplateZone) => {
  const middle = x + w / 2;
  return middle < 1 / 3 ? 0 : middle > 2 / 3 ? 1 : 0.5;
};

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

/**
 * The same design on a canvas of another shape. Photos and letters keep their
 * proportions; the banner stays at the bottom and the logo at the top.
 */
export function resizeTemplate<T extends TemplateShape>(
  template: T,
  { canvasWidth, canvasHeight }: Pick<TemplateShape, "canvasWidth" | "canvasHeight">,
): T {
  if (template.canvasWidth === canvasWidth && template.canvasHeight === canvasHeight) return template;
  const widthScale = canvasWidth / template.canvasWidth;
  const heightRatio = canvasHeight / (template.canvasHeight * widthScale);
  const shrink = Math.min(1, heightRatio ** SHRINK);
  // Heights are shares of the canvas, so they also change with its shape.
  const heightScale = shrink / heightRatio;
  const lineScale = shrink * widthScale;

  const leader = template.zones.find((z) => z.kind === "leader");
  // The leader's name plate stays as wide as the photo above it.
  const isLeaderPlate = ({ kind, background, x, w }: TemplateZone) =>
    kind === "text" && !!background && !!leader && Math.abs(x + w - leader.x - leader.w) < 0.02 && w < leader.w * 1.2;

  const resize = (zone: TemplateZone): TemplateZone => {
    if (zone.kind === "media") {
      // The window for the video takes all the room between the words above and below it.
      const y = zone.y * heightScale;
      const end = LABEL_TOP - (LABEL_TOP - zone.y - zone.h) * heightScale;
      return { ...zone, y, h: Math.max(0.1, end - y), ...(zone.borderWidth && { borderWidth: zone.borderWidth * lineScale }) };
    }
    if (zone.kind === "ai_label" || zone.slant || zone.h > FRAME_HEIGHT) return zone;
    const isPicture = zone.kind === "photo" || zone.kind === "leader" || zone.kind === "logo" || zone.kind === "image";
    const bottom = zone.y + zone.h;
    const w = isPicture || isLeaderPlate(zone) ? zone.w * shrink : zone.w;
    // A shade that runs to the bottom edge still does.
    const isToEdge = bottom > LABEL_TOP + 0.01;
    const isAtBottom = zone.y + zone.h / 2 > 0.5;
    const top = isAtBottom ? LABEL_TOP - (LABEL_TOP - zone.y) * heightScale : zone.y * heightScale;
    const y = clamp(top, 1);
    return {
      ...zone,
      x: clamp(zone.x + (zone.w - w) * side(zone), 1 - w),
      w,
      y,
      h: clamp(isToEdge ? bottom - y : zone.h * heightScale, 1 - y),
      ...(zone.fontSize && { fontSize: Math.max(MIN_FONT_SIZE, zone.fontSize * lineScale) }),
      ...(zone.strokeWidth && { strokeWidth: zone.strokeWidth * lineScale }),
      ...(zone.borderWidth && { borderWidth: zone.borderWidth * lineScale }),
    };
  };
  return { ...template, canvasWidth, canvasHeight, zones: template.zones.map(resize) };
}
