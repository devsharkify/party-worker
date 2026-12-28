/**
 * Named, explainable checks on one worker's house surveys. Each result is a
 * reason to look closer, never proof: nothing is taken away automatically.
 */

export interface CheckSurvey {
  id: string;
  workerId: string;
  boothId: string;
  /** Same house = same key, so a second visit is not counted as another house. */
  houseKey: string;
  householdName: string;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  visitDate: Date;
  /** How many of the optional questions were left empty, 0 to 1. */
  blankShare: number;
}

export type CheckKind = "too_fast" | "same_place" | "far_away" | "same_phone" | "mostly_blank";

export interface SurveyFlag {
  kind: CheckKind;
  severity: "high" | "medium";
  /** The number that tripped the check: houses, or kilometres for far_away. */
  value: number;
  surveyIds: string[];
  examples: string[];
}

const FAST_WINDOW_MS = 60 * 60_000;
const FAST_MAX_HOUSES = 10;
/** About 11 metres. Flats share a spot, so a few houses together is normal. */
const PLACE_DECIMALS = 4;
const PLACE_MIN_HOUSES = 5;
const FAR_KM = 5;
const FAR_MIN_PEERS = 3;
const PHONE_MIN_HOUSES = 3;
const BLANK_SHARE = 0.7;
const BLANK_MIN_SURVEYS = 5;
const BLANK_MIN_RATIO = 0.3;
const MAX_EXAMPLES = 5;
const INDIA = { lat: [6, 38], lng: [68, 98] } as const;

export interface Point {
  lat: number;
  lng: number;
}

/** Everything about the area that one worker's surveys are compared with. */
export interface AreaFacts {
  housesByPhone: Map<string, Set<string>>;
  pointsByBooth: Map<string, Array<Point & { workerId: string }>>;
}

/** Last ten digits, so "+91 98…" and "098…" are the same phone. */
export function phoneKey(mobile: string | null): string | null {
  const digits = (mobile ?? "").replace(/\D/g, "").slice(-10);
  return digits.length === 10 ? digits : null;
}

const houses = (list: CheckSurvey[]) => new Set(list.map((s) => s.houseKey)).size;
const hasPlace = (s: CheckSurvey) => s.latitude !== null && s.longitude !== null;

export function collectAreaFacts(all: CheckSurvey[]): AreaFacts {
  const housesByPhone: AreaFacts["housesByPhone"] = new Map();
  const pointsByBooth: AreaFacts["pointsByBooth"] = new Map();
  for (const s of all) {
    if (s.phone) {
      const set = housesByPhone.get(s.phone) ?? new Set<string>();
      set.add(s.houseKey);
      housesByPhone.set(s.phone, set);
    }
    if (hasPlace(s)) {
      const list = pointsByBooth.get(s.boothId) ?? [];
      list.push({ lat: s.latitude!, lng: s.longitude!, workerId: s.workerId });
      pointsByBooth.set(s.boothId, list);
    }
  }
  return { housesByPhone, pointsByBooth };
}

function flag(kind: CheckKind, severity: SurveyFlag["severity"], value: number, hits: CheckSurvey[]): SurveyFlag {
  return {
    kind,
    severity,
    value,
    surveyIds: hits.map((s) => s.id),
    examples: [...new Set(hits.map((s) => s.householdName))].slice(0, MAX_EXAMPLES),
  };
}

function tooFast(own: CheckSurvey[]): SurveyFlag | null {
  const sorted = [...own].sort((a, b) => a.visitDate.getTime() - b.visitDate.getTime());
  let worst: CheckSurvey[] = [];
  let worstHouses = 0;
  let start = 0;
  for (let end = 0; end < sorted.length; end++) {
    while (sorted[end]!.visitDate.getTime() - sorted[start]!.visitDate.getTime() > FAST_WINDOW_MS) start++;
    // Only count houses when the window could beat the worst one so far.
    if (end - start + 1 <= Math.max(worstHouses, FAST_MAX_HOUSES)) continue;
    const window = sorted.slice(start, end + 1);
    const count = houses(window);
    if (count > worstHouses) {
      worst = window;
      worstHouses = count;
    }
  }
  return worstHouses > FAST_MAX_HOUSES ? flag("too_fast", "high", worstHouses, worst) : null;
}

function samePlace(own: CheckSurvey[]): SurveyFlag | null {
  const spots = new Map<string, CheckSurvey[]>();
  for (const s of own.filter(hasPlace)) {
    const key = `${s.latitude!.toFixed(PLACE_DECIMALS)},${s.longitude!.toFixed(PLACE_DECIMALS)}`;
    spots.set(key, [...(spots.get(key) ?? []), s]);
  }
  const worst = [...spots.values()].sort((a, b) => houses(b) - houses(a))[0];
  if (!worst || houses(worst) < PLACE_MIN_HOUSES) return null;
  return flag("same_place", "high", houses(worst), worst);
}

export function distanceKm(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

function farAway(own: CheckSurvey[], area: AreaFacts): SurveyFlag | null {
  const centres = new Map<string, Point | null>();
  const centreOf = (boothId: string, workerId: string): Point | null => {
    if (!centres.has(boothId)) {
      const others = (area.pointsByBooth.get(boothId) ?? []).filter((p) => p.workerId !== workerId);
      centres.set(
        boothId,
        // The middle value, so one wrong location cannot drag the centre away.
        others.length >= FAR_MIN_PEERS ? { lat: median(others.map((p) => p.lat)), lng: median(others.map((p) => p.lng)) } : null,
      );
    }
    return centres.get(boothId)!;
  };
  let farthest = 0;
  const hits = own.filter(hasPlace).filter((s) => {
    const here = { lat: s.latitude!, lng: s.longitude! };
    const centre = centreOf(s.boothId, s.workerId);
    if (!centre) {
      return here.lat < INDIA.lat[0] || here.lat > INDIA.lat[1] || here.lng < INDIA.lng[0] || here.lng > INDIA.lng[1];
    }
    const km = distanceKm(here, centre);
    if (km > FAR_KM) farthest = Math.max(farthest, km);
    return km > FAR_KM;
  });
  return hits.length > 0 ? flag("far_away", "medium", Math.round(farthest), hits) : null;
}

function samePhone(own: CheckSurvey[], area: AreaFacts): SurveyFlag | null {
  const count = (s: CheckSurvey) => (s.phone ? (area.housesByPhone.get(s.phone)?.size ?? 0) : 0);
  const hits = own.filter((s) => count(s) >= PHONE_MIN_HOUSES);
  return hits.length > 0 ? flag("same_phone", "medium", Math.max(...hits.map(count)), hits) : null;
}

function mostlyBlank(own: CheckSurvey[]): SurveyFlag | null {
  if (own.length < BLANK_MIN_SURVEYS) return null;
  const hits = own.filter((s) => s.blankShare >= BLANK_SHARE);
  return hits.length / own.length >= BLANK_MIN_RATIO ? flag("mostly_blank", "medium", hits.length, hits) : null;
}

export function checkWorker(own: CheckSurvey[], area: AreaFacts): SurveyFlag[] {
  return [tooFast(own), samePlace(own), samePhone(own, area), farAway(own, area), mostlyBlank(own)].filter(
    (f): f is SurveyFlag => f !== null,
  );
}
