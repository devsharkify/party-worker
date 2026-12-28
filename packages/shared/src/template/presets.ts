import type { TemplateZone } from "../schemas";
import { AI_LABEL_MIN_AREA, type TemplateShape } from "./layout";

export interface TemplatePreset extends TemplateShape {
  id: string;
  name: string;
  nameTe: string;
}

const NAVY = "#0B1F3A";
const GOLD = "#FFD54A";
const DARK_GOLD = "#8A5E00";
const WHITE = "#FFFFFF";
// From the party logo.
const PARTY_GOLD = "#F5C518";
const PARTY_BLUE = "#283F86";
const DEEP_BLUE = "#101C4D";
const PARTY_GREEN = "#1F5A2E";

const LEADER_NAME = "శ్రీమతి కల్వకుంట్ల\nకవిత గారు";
const SLOGAN = "జై తెలంగాణ";

type Draft = Omit<TemplateZone, "id" | "rotation"> & { rotation?: number };
const zones = (...drafts: Draft[]): TemplateZone[] =>
  drafts.map((draft, i) => ({ rotation: 0, ...draft, id: `p${i + 1}` }));

const PORTRAIT = { canvasWidth: 1080, canvasHeight: 1920 };
const SQUARE = { canvasWidth: 1080, canvasHeight: 1080 };
const POST = { canvasWidth: 1080, canvasHeight: 1350 };

/** Height / width of the built-in cut-out photo of the leader. */
const LEADER_RATIO = 0.91;
/** Banners end here; the "made with AI" label is below. Keep them low, so the video stays visible. */
const BANNER_BOTTOM = 1 - AI_LABEL_MIN_AREA;

type Canvas = Pick<TemplateShape, "canvasWidth" | "canvasHeight">;

/**
 * Kavitha standing at the right edge, straight on the banner, with the name plate
 * in front. The photo ends at its right and lower edges, so those stay hidden.
 */
const leaderAtRight = (
  { canvasWidth, canvasHeight }: Canvas,
  { right = 1, y: top, w, plateH, fontSize, color, background }: {
    /** Left out: the name plate ends exactly at the lower edge of the banner. */
    right?: number; y?: number; w: number; plateH: number; fontSize: number; color: string; background: string;
  },
): Draft[] => {
  const h = (w * LEADER_RATIO * canvasWidth) / canvasHeight;
  const y = top ?? BANNER_BOTTOM - h - plateH * 0.25;
  return [
    { kind: "leader", x: right - w, y, w, h },
    { kind: "text", x: right - w - 0.01, y: y + h - plateH * 0.75, w: w + 0.01, h: plateH, fontSize, color, align: "center", bold: true, background, text: LEADER_NAME },
  ];
};

/** The same, small, in the top right corner. */
const leaderCorner = (canvas: Canvas, place: { right?: number; y?: number } = {}): Draft[] =>
  leaderAtRight(canvas, {
    y: 0.012, w: 0.22, plateH: (0.068 * canvas.canvasWidth) / canvas.canvasHeight, fontSize: 26,
    color: DEEP_BLUE, background: PARTY_GOLD, ...place,
  });

/** Dark green with a slanted red band, and the headline of the post at the top. */
const newsReelGround = (): Draft[] => [
  { kind: "box", x: 0, y: 0, w: 1, h: 1, background: "#14352A" },
  { kind: "box", x: 0, y: 0, w: 1, h: 0.66, background: "#A30D12", slant: 0.12 },
  { kind: "box", x: 0, y: 0, w: 1, h: 0.66, background: "#3D0306", fade: true, slant: 0.12 },
  { kind: "title", x: 0.06, y: 0.087, w: 0.88, h: 0.165, fontSize: 84, color: WHITE, firstLineColor: "#FFD21F", align: "center", bold: true, shadow: true },
];

const CLASSIC_TEMPLATE: TemplatePreset = {
  id: "classic",
  name: "Classic",
  nameTe: "క్లాసిక్",
  ...PORTRAIT,
  zones: zones(
    { kind: "box", x: 0, y: 0.72, w: 1, h: 0.28, background: "#000000AD", fade: true },
    { kind: "photo", x: 0.05, y: 0.836, w: 0.15, h: 0.0844, shape: "circle", borderColor: WHITE, borderWidth: 7 },
    { kind: "name", x: 0.23, y: 0.832, w: 0.72, h: 0.041, fontSize: 58, color: WHITE, align: "left", bold: true, shadow: true },
    { kind: "designation", x: 0.23, y: 0.873, w: 0.72, h: 0.026, fontSize: 36, color: GOLD, align: "left", bold: true },
    { kind: "booth", x: 0.23, y: 0.899, w: 0.72, h: 0.026, fontSize: 34, color: WHITE, align: "left" },
    ...leaderCorner(PORTRAIT),
  ),
};

/** News card with the leader beside the worker's name. */
const NEWS_REEL_LEADER_TEMPLATE: TemplatePreset = {
  id: "news-reel-leader",
  name: "News reel with leader",
  nameTe: "నాయకురాలితో న్యూస్ రీల్",
  ...PORTRAIT,
  zones: zones(
    ...newsReelGround(),
    { kind: "media", x: 0.08, y: 0.262, w: 0.84, h: 0.478, radius: 0.11, borderColor: WHITE, borderWidth: 10 },
    ...leaderAtRight(PORTRAIT, { w: 0.3, plateH: 0.047, fontSize: 36, color: DEEP_BLUE, background: PARTY_GOLD }),
    { kind: "photo", x: 0.03, y: 0.792, w: 0.18, h: 0.1013, shape: "circle", borderColor: PARTY_GOLD, borderWidth: 8 },
    { kind: "name", x: 0.225, y: 0.787, w: 0.45, h: 0.046, fontSize: 60, color: PARTY_GOLD, align: "center", bold: true, shadow: true },
    { kind: "booth", x: 0.225, y: 0.835, w: 0.45, h: 0.034, fontSize: 40, color: WHITE, align: "center", bold: true, shadow: true },
    { kind: "designation", x: 0.225, y: 0.871, w: 0.45, h: 0.034, fontSize: 40, color: WHITE, align: "center", bold: true, shadow: true },
  ),
};

/** The look of every post without a design of its own: a Telugu political flex banner under the full video. */
export const DEFAULT_TEMPLATE: TemplatePreset = {
  id: "flex-blue",
  name: "Leader flex, blue",
  nameTe: "నాయకురాలి ఫ్లెక్స్ (నీలం)",
  ...PORTRAIT,
  zones: zones(
    { kind: "box", x: 0, y: 0.815, w: 1, h: 0.115, background: DEEP_BLUE, backgroundTo: PARTY_BLUE, rays: "#F5C51826" },
    { kind: "box", x: 0, y: 0.809, w: 1, h: 0.006, background: PARTY_GOLD },
    { kind: "box", x: 0, y: 0.815, w: 1, h: 0.003, background: PARTY_GREEN },
    ...leaderAtRight(PORTRAIT, { w: 0.32, plateH: 0.05, fontSize: 38, color: DEEP_BLUE, background: PARTY_GOLD }),
    { kind: "photo", x: 0.025, y: 0.829, w: 0.155, h: 0.0872, shape: "circle", borderColor: WHITE, borderWidth: 8 },
    { kind: "text", x: 0.195, y: 0.82, w: 0.465, h: 0.033, fontSize: 46, color: PARTY_GOLD, align: "center", bold: true, strokeColor: "#07102E", strokeWidth: 8, text: SLOGAN },
    { kind: "name", x: 0.195, y: 0.853, w: 0.465, h: 0.042, fontSize: 60, color: WHITE, align: "center", bold: true, strokeColor: "#07102E", strokeWidth: 8 },
    { kind: "booth", x: 0.195, y: 0.897, w: 0.2275, h: 0.027, fontSize: 30, color: WHITE, align: "center", bold: true, background: PARTY_GREEN, radius: 0.3 },
    { kind: "designation", x: 0.4325, y: 0.897, w: 0.2275, h: 0.027, fontSize: 30, color: DEEP_BLUE, align: "center", bold: true, background: PARTY_GOLD, radius: 0.3 },
    { kind: "logo", x: 0.03, y: 0.018, w: 0.11, h: 0.0619, shape: "circle", borderColor: WHITE, borderWidth: 5 },
  ),
};

/** Ready-made starting points for the designer. */
export const TEMPLATE_PRESETS: readonly TemplatePreset[] = [
  DEFAULT_TEMPLATE,
  NEWS_REEL_LEADER_TEMPLATE,
  {
    id: "news-reel",
    name: "News reel",
    nameTe: "న్యూస్ రీల్",
    ...PORTRAIT,
    zones: zones(
      ...newsReelGround(),
      { kind: "media", x: 0.08, y: 0.262, w: 0.84, h: 0.515, radius: 0.11, borderColor: WHITE, borderWidth: 10 },
      { kind: "name", x: 0.06, y: 0.79, w: 0.88, h: 0.044, fontSize: 64, color: PARTY_GOLD, align: "center", bold: true, shadow: true },
      { kind: "booth", x: 0.06, y: 0.836, w: 0.88, h: 0.036, fontSize: 44, color: WHITE, align: "center", bold: true, shadow: true },
      { kind: "designation", x: 0.06, y: 0.874, w: 0.88, h: 0.036, fontSize: 44, color: WHITE, align: "center", bold: true, shadow: true },
    ),
  },
  {
    id: "flex-gold",
    name: "Leader flex, gold",
    nameTe: "నాయకురాలి ఫ్లెక్స్ (పసుపు)",
    ...PORTRAIT,
    zones: zones(
      { kind: "box", x: 0, y: 0.815, w: 1, h: 0.115, background: "#FFE27A", backgroundTo: "#F0AE12", rays: "#FFFFFF66" },
      { kind: "box", x: 0, y: 0.809, w: 1, h: 0.006, background: PARTY_GREEN },
      ...leaderAtRight(PORTRAIT, { w: 0.32, plateH: 0.05, fontSize: 38, color: WHITE, background: PARTY_BLUE }),
      { kind: "photo", x: 0.025, y: 0.829, w: 0.155, h: 0.0872, radius: 0.15, borderColor: WHITE, borderWidth: 8 },
      { kind: "text", x: 0.195, y: 0.82, w: 0.465, h: 0.033, fontSize: 46, color: WHITE, align: "center", bold: true, strokeColor: PARTY_GREEN, strokeWidth: 10, text: SLOGAN },
      { kind: "name", x: 0.195, y: 0.853, w: 0.465, h: 0.042, fontSize: 60, color: PARTY_BLUE, align: "center", bold: true, strokeColor: WHITE, strokeWidth: 9 },
      { kind: "booth", x: 0.195, y: 0.897, w: 0.2275, h: 0.027, fontSize: 30, color: WHITE, align: "center", bold: true, background: PARTY_BLUE, radius: 0.3 },
      { kind: "designation", x: 0.4325, y: 0.897, w: 0.2275, h: 0.027, fontSize: 30, color: WHITE, align: "center", bold: true, background: PARTY_GREEN, radius: 0.3 },
      { kind: "logo", x: 0.03, y: 0.018, w: 0.11, h: 0.0619, shape: "circle", borderColor: WHITE, borderWidth: 5 },
    ),
  },
  {
    id: "flex-green",
    name: "Leader flex, green",
    nameTe: "నాయకురాలి ఫ్లెక్స్ (ఆకుపచ్చ)",
    ...POST,
    zones: zones(
      { kind: "box", x: 0, y: 0, w: 1, h: 0.095, background: DEEP_BLUE, backgroundTo: PARTY_BLUE, rays: "#F5C51826" },
      { kind: "box", x: 0, y: 0.095, w: 1, h: 0.007, background: PARTY_GOLD },
      { kind: "logo", x: 0.025, y: 0.0095, w: 0.095, h: 0.076, shape: "circle", borderColor: WHITE, borderWidth: 4 },
      { kind: "text", x: 0.14, y: 0.004, w: 0.83, h: 0.053, fontSize: 54, color: PARTY_GOLD, align: "center", bold: true, strokeColor: "#07102E", strokeWidth: 7, text: "తెలంగాణ రక్షణ సేన" },
      { kind: "text", x: 0.14, y: 0.057, w: 0.83, h: 0.034, fontSize: 34, color: WHITE, align: "center", bold: true, text: SLOGAN },
      { kind: "box", x: 0, y: 0.8, w: 1, h: 0.13, background: PARTY_GREEN, backgroundTo: "#2F7D40", rays: "#FFFFFF1A" },
      { kind: "box", x: 0, y: 0.793, w: 1, h: 0.007, background: PARTY_GOLD },
      ...leaderAtRight(POST, { w: 0.3, plateH: 0.064, fontSize: 34, color: DEEP_BLUE, background: PARTY_GOLD }),
      { kind: "photo", x: 0.025, y: 0.813, w: 0.13, h: 0.104, shape: "circle", borderColor: WHITE, borderWidth: 7 },
      { kind: "name", x: 0.175, y: 0.807, w: 0.505, h: 0.062, fontSize: 60, color: PARTY_GOLD, align: "center", bold: true, strokeColor: "#0A2A12", strokeWidth: 8 },
      { kind: "booth", x: 0.175, y: 0.876, w: 0.2475, h: 0.04, fontSize: 32, color: DEEP_BLUE, align: "center", bold: true, background: PARTY_GOLD, radius: 0.3 },
      { kind: "designation", x: 0.4325, y: 0.876, w: 0.2475, h: 0.04, fontSize: 32, color: WHITE, align: "center", bold: true, background: PARTY_BLUE, radius: 0.3 },
    ),
  },
  CLASSIC_TEMPLATE,
  {
    id: "party-strip",
    name: "Party strip",
    nameTe: "పార్టీ స్ట్రిప్",
    ...PORTRAIT,
    zones: zones(
      { kind: "box", x: 0, y: 0.836, w: 1, h: 0.094, background: WHITE },
      { kind: "box", x: 0, y: 0.831, w: 1, h: 0.005, background: "#F5B301" },
      { kind: "logo", x: 0.03, y: 0.8436, w: 0.14, h: 0.0788, shape: "circle" },
      { kind: "name", x: 0.19, y: 0.841, w: 0.62, h: 0.048, fontSize: 68, color: NAVY, align: "center", bold: true },
      { kind: "booth", x: 0.19, y: 0.89, w: 0.62, h: 0.032, fontSize: 42, color: DARK_GOLD, align: "center", bold: true },
      { kind: "photo", x: 0.83, y: 0.8436, w: 0.14, h: 0.0788, shape: "circle", borderColor: NAVY, borderWidth: 5 },
      ...leaderCorner(PORTRAIT),
    ),
  },
  {
    id: "big-photo",
    name: "Big photo",
    nameTe: "పెద్ద ఫోటో",
    ...PORTRAIT,
    zones: zones(
      { kind: "box", x: 0, y: 0.6, w: 1, h: 0.4, background: "#0B1F3AF0", fade: true },
      { kind: "photo", x: 0.36, y: 0.665, w: 0.28, h: 0.1575, shape: "circle", borderColor: GOLD, borderWidth: 11 },
      { kind: "name", x: 0.06, y: 0.828, w: 0.88, h: 0.046, fontSize: 68, color: WHITE, align: "center", bold: true, shadow: true },
      { kind: "designation", x: 0.1, y: 0.874, w: 0.8, h: 0.027, fontSize: 38, color: GOLD, align: "center", bold: true },
      { kind: "booth", x: 0.1, y: 0.901, w: 0.8, h: 0.026, fontSize: 36, color: WHITE, align: "center" },
      { kind: "logo", x: 0.03, y: 0.018, w: 0.11, h: 0.0619, shape: "circle" },
      ...leaderCorner(PORTRAIT),
    ),
  },
  {
    id: "festival",
    name: "Festival wishes",
    nameTe: "పండుగ శుభాకాంక్షలు",
    ...POST,
    zones: zones(
      { kind: "box", x: 0.02, y: 0.016, w: 0.96, h: 0.898, borderColor: "#F5B301", borderWidth: 14, radius: 0.08 },
      { kind: "box", x: 0.07, y: 0.772, w: 0.86, h: 0.12, background: "#FFF8E1F2", radius: 0.35 },
      { kind: "photo", x: 0.1, y: 0.782, w: 0.125, h: 0.1, shape: "circle", borderColor: "#F5B301", borderWidth: 6 },
      { kind: "text", x: 0.255, y: 0.777, w: 0.64, h: 0.03, fontSize: 28, color: DARK_GOLD, align: "left", text: "శుభాకాంక్షలతో" },
      { kind: "name", x: 0.255, y: 0.807, w: 0.64, h: 0.047, fontSize: 48, color: NAVY, align: "left", bold: true },
      { kind: "booth", x: 0.255, y: 0.854, w: 0.64, h: 0.031, fontSize: 30, color: NAVY, align: "left" },
      { kind: "logo", x: 0.06, y: 0.045, w: 0.11, h: 0.088, shape: "circle" },
      ...leaderCorner(POST, { right: 0.965, y: 0.03 }),
    ),
  },
  {
    id: "news-card",
    name: "News card",
    nameTe: "న్యూస్ కార్డ్",
    ...SQUARE,
    zones: zones(
      { kind: "box", x: 0, y: 0.805, w: 1, h: 0.125, background: NAVY },
      { kind: "box", x: 0, y: 0.805, w: 0.014, h: 0.125, background: "#F5B301" },
      { kind: "photo", x: 0.035, y: 0.8175, w: 0.1, h: 0.1, radius: 0.2, borderColor: WHITE, borderWidth: 4 },
      { kind: "name", x: 0.16, y: 0.811, w: 0.68, h: 0.066, fontSize: 52, color: WHITE, align: "left", bold: true },
      { kind: "booth", x: 0.16, y: 0.877, w: 0.68, h: 0.045, fontSize: 34, color: GOLD, align: "left" },
      { kind: "logo", x: 0.865, y: 0.8175, w: 0.1, h: 0.1, shape: "circle" },
      ...leaderCorner(SQUARE),
    ),
  },
  {
    id: "side-card",
    name: "Side card",
    nameTe: "సైడ్ కార్డ్",
    ...PORTRAIT,
    zones: zones(
      { kind: "box", x: 0.04, y: 0.823, w: 0.92, h: 0.097, background: "#FFFFFFF0", radius: 0.25 },
      { kind: "photo", x: 0.07, y: 0.796, w: 0.18, h: 0.1165, radius: 0.12, borderColor: WHITE, borderWidth: 8 },
      { kind: "name", x: 0.28, y: 0.828, w: 0.65, h: 0.039, fontSize: 56, color: NAVY, align: "left", bold: true },
      { kind: "designation", x: 0.28, y: 0.867, w: 0.65, h: 0.025, fontSize: 34, color: DARK_GOLD, align: "left", bold: true },
      { kind: "booth", x: 0.28, y: 0.891, w: 0.65, h: 0.024, fontSize: 32, color: "#334155", align: "left" },
      { kind: "logo", x: 0.03, y: 0.018, w: 0.11, h: 0.0619, shape: "circle" },
      ...leaderCorner(PORTRAIT),
    ),
  },
];
