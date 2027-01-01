import type { ElectionKind, ElectionView, SupporterStatus } from "@pw/shared";
import { colors } from "../../theme";

export type Say = (te: string, en: string) => string;

const KIND: Record<ElectionKind, { te: string; en: string }> = {
  assembly_bypoll: { te: "ఉప ఎన్నిక", en: "By-election" },
  mlc_graduates: { te: "పట్టభద్రుల MLC", en: "Graduates' MLC" },
  mlc_teachers: { te: "ఉపాధ్యాయుల MLC", en: "Teachers' MLC" },
  local_body: { te: "స్థానిక ఎన్నికలు", en: "Local election" },
};
export const kindLabel = (kind: ElectionKind, say: Say) => say(KIND[kind].te, KIND[kind].en);

export const STATUSES: Array<{ key: SupporterStatus; te: string; en: string; color: string }> = [
  { key: "supporter", te: "మద్దతు", en: "With us", color: colors.success },
  { key: "undecided", te: "తేల్చుకోలేదు", en: "Undecided", color: colors.goldDark },
  { key: "not_with_us", te: "మద్దతు లేదు", en: "Not with us", color: colors.danger },
  { key: "new", te: "ఇంకా అడగలేదు", en: "Not asked yet", color: colors.textMuted },
];
export const statusOf = (key: SupporterStatus) => STATUSES.find((s) => s.key === key) ?? STATUSES[3]!;

export const electionTitle = (e: ElectionView, isTelugu: boolean) => (isTelugu && e.titleTe) || e.title;
export const candidateOf = (e: ElectionView, isTelugu: boolean) => (isTelugu && e.candidateNameTe) || e.candidateName;
export const noteOf = (e: ElectionView, isTelugu: boolean) => (isTelugu && e.noteTe) || e.note;

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Whole days until polling, counted in Indian dates; negative once it is over. */
export function daysLeft(pollDate: string, now = Date.now()): number {
  const today = Math.floor((now + IST_OFFSET_MS) / DAY_MS);
  return Math.round(Date.parse(`${pollDate}T00:00:00Z`) / DAY_MS) - today;
}

export function pollDayText(pollDate: string, isTelugu: boolean): string {
  return new Date(`${pollDate}T00:00:00Z`).toLocaleDateString(isTelugu ? "te-IN" : "en-IN", {
    weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  });
}

export function countdownText(pollDate: string | null, say: Say): string {
  if (!pollDate) return say("పోలింగ్ తేదీ ఇంకా ప్రకటించలేదు", "Polling date not announced yet");
  const days = daysLeft(pollDate);
  if (days === 0) return say("ఈ రోజే పోలింగ్", "Polling is today");
  if (days < 0) return say("పోలింగ్ ముగిసింది", "Polling is over");
  return days === 1 ? say("రేపే పోలింగ్", "Polling is tomorrow") : say(`పోలింగ్‌కు ${days} రోజులు`, `${days} days to polling`);
}
