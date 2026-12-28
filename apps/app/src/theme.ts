import { Platform } from "react-native";

/**
 * myTRS design system — TRS official brand palette.
 *
 *   Navy   #1A3580   primary  — header, primary actions, key text
 *   Gold   #E8A820   accent   — hero CTAs, badges, highlights, active states
 *   Green  #2B5216   tertiary — success, supporting accents
 *
 * Naming convention preserved so existing screen code keeps working —
 * `primary` is navy.
 *
 * One light world: white background, white cards with a hairline border. Navy blocks mark the one most
 * important thing on a screen. Gold means achievement or the single main action.
 */

export const colors = {
  // Surfaces: white page, white cards set apart by their border
  bg: "#FFFFFF",
  bgElevated: "#FFFFFF",
  bgDeep: "#EDF0F5",
  card: "#FFFFFF",
  cardMuted: "#F3F5F9",

  // Primary brand: NAVY
  primary: "#1A3580",
  primaryDark: "#0F1F4E",
  primarySoft: "#E8EDF7",

  // Accent: GOLD
  gold: "#E8A820",
  goldDark: "#8A5E00", // readable as text on white
  goldSoft: "#FCF2D9",

  // Tertiary: GREEN
  green: "#2B5216",
  greenSoft: "#E6EFD7",

  // Aliases used by some legacy components
  navy: "#0F1F4E",
  navyDark: "#0A1535",

  // Official TRS emblem palette (used by TRSLogo + banner)
  trsGold: "#E8A820",
  trsNavy: "#1A3580",
  trsGreen: "#2B5216",

  // Text
  text: "#0F1F4E",
  textOnDark: "#FFFFFF",
  textMuted: "#565F73",
  textMutedOnDark: "#B8C2DA",

  // Borders + neutrals
  border: "#DDE2EA",
  borderOnDark: "#2A4A8E",

  // Semantic
  danger: "#DC2626",
  success: "#16A34A",

  // Skeleton loading states
  skeleton: "#EEF0F5",
  skeletonOnDark: "#2A4A8E",
};

/** Tier colours, dark enough to read as text on white. */
export const tierColor: Record<string, string> = {
  karyakarta: "#5B677A",
  sevak: "#0369A1",
  pramukh: "#6D28D9",
  nayak: "#B93A09",
  ratna: "#8A5E00",
};

/** The same tiers on navy. */
export const tierColorOnDark: Record<string, string> = {
  karyakarta: "#B8C2DA",
  sevak: "#7DD3FC",
  pramukh: "#C4B5FD",
  nayak: "#FDBA74",
  ratna: "#F3C04B",
};

/** Subtle tint of a tier color for backgrounds. */
export const tint = (hex: string, alpha = "22") => hex + alpha;

export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 };
export const space = (n: number) => n * 4;

/** Space between the phone's status bar (network, time, battery) and a page header. */
export const HEADER_TOP_GAP = 16;

/** Barely-there lift: cards are separated by their hairline border, not by a halo. */
export const shadow = {
  shadowColor: "#0F1F4E",
  shadowOpacity: 0.04,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 3 },
  elevation: 1,
} as const;

/** Stronger shadow for hero CTAs and floating elements. */
export const shadowLg = {
  shadowColor: "#0F1F4E",
  shadowOpacity: 0.18,
  shadowRadius: 26,
  shadowOffset: { width: 0, height: 8 },
  elevation: 6,
} as const;

export const fontWeight = {
  regular: "500",
  semibold: "600",
  bold: "700",
  heavy: "700",
} as const;

/**
 * Anek Telugu draws Telugu and Latin as one family, so mixed lines sit level.
 * Loaded by the expo-font plugin (app.json) on phones and public/index.html on web.
 */
export const fontFamily = Platform.select({
  web: '"Anek Telugu", system-ui, "Noto Sans Telugu", sans-serif',
  default: "Anek Telugu",
}) as string;

/**
 * Line-height helper — always 1.5× the font size: Telugu has marks above and below.
 * Use in every Text style: lineHeight: lh(fontSize).
 */
export const lh = (fontSize: number): number => Math.round(fontSize * 1.5);
