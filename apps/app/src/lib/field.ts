/**
 * Field duty module — shared types + helpers.
 * Mirrors the /field/* API contract exactly.
 */

import { getPosition } from "./location";

/** GET /field/me */
export interface FieldMe {
  onDuty: boolean;
  updatedAt: string | null;
}

/** GET /field/team — one team member row (leader/admin only). */
export interface FieldTeamMember {
  userId: string;
  name: string;
  role: string;
  phone: string | null;
  unitName: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  onDuty: boolean;
  updatedAt: string | null;
}

/** A live-position update is considered fresh for this long. */
export const FRESH_WINDOW_MS = 3 * 60 * 1000;

/** Re-post the live position this often while duty is ON. */
export const DUTY_PING_INTERVAL_MS = 60 * 1000;

/** True when the timestamp is within the freshness window. */
export function isFresh(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) && Date.now() - t <= FRESH_WINDOW_MS;
}

/**
 * Short relative time — "2 నిమిషాల క్రితం" / "2 min ago" style.
 * Falls back to a dash for missing timestamps.
 */
export function timeAgo(iso: string | null | undefined, lang: "te" | "en"): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "—";
  const mins = Math.floor((Date.now() - t) / 60000);
  if (mins < 1) return lang === "te" ? "ఇప్పుడే" : "just now";
  if (mins < 60) return lang === "te" ? `${mins} నిమిషాల క్రితం` : `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return lang === "te" ? `${hours} గంటల క్రితం` : `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return lang === "te" ? `${days} రోజుల క్రితం` : `${days} d ago`;
}

// The ping loop lives outside React so that leaving the Voters screen does not
// stop duty. Timers still pause while the OS has the app suspended.
type Api = <T>(path: string, opts?: RequestInit) => Promise<T>;

let pingTimer: ReturnType<typeof setInterval> | null = null;
let pingRun = 0;
const pingListeners = new Set<() => void>();

export async function sendDutyPosition(api: Api, run?: number): Promise<void> {
  const pos = await getPosition();
  // Duty was switched off while we were waiting for a GPS fix.
  if (run !== undefined && run !== pingRun) return;
  await api<{ ok: boolean; onDuty: boolean }>("/field/location", {
    method: "POST",
    body: JSON.stringify({ ...pos, onDuty: true }),
  });
  pingListeners.forEach((listener) => listener());
}

export function stopDutyPings(): void {
  pingRun += 1;
  if (pingTimer != null) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
}

/** (Re)start the loop. `immediately` sends one ping without waiting a tick. */
export function startDutyPings(api: Api, immediately = false): void {
  stopDutyPings();
  const run = pingRun;
  const tick = () => {
    void sendDutyPosition(api, run).catch(() => {
      // Transient ping failure — keep trying on the next tick.
    });
  };
  pingTimer = setInterval(tick, DUTY_PING_INTERVAL_MS);
  if (immediately) tick();
}

/** Called after every successful ping. Returns the unsubscribe function. */
export function onDutyPing(listener: () => void): () => void {
  pingListeners.add(listener);
  return () => {
    pingListeners.delete(listener);
  };
}
