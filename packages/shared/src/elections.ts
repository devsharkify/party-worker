import { z } from "zod";
import { phoneSchema } from "./schemas";

/** Elections the party fights. HQ fills in the facts; nothing about a real election is fixed in the app. */
export const ElectionKind = z.enum(["assembly_bypoll", "mlc_graduates", "mlc_teachers", "local_body"]);
export type ElectionKind = z.infer<typeof ElectionKind>;

/** Graduates and teachers have their own voter list, so the team builds a list of contacts for them. */
export const isMlc = (kind: ElectionKind): boolean => kind === "mlc_graduates" || kind === "mlc_teachers";

export const SupporterStatus = z.enum(["new", "supporter", "undecided", "not_with_us"]);
export type SupporterStatus = z.infer<typeof SupporterStatus>;

const text = (max: number) => z.string().trim().max(max);
const optionalNull = (max: number) =>
  text(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null));

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const isRealDay = (v: string) => {
  const day = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(v);
};
/** A calendar day without a time, so it is the same day in every time zone. */
const day = z.string().regex(DATE_ONLY, "Use YYYY-MM-DD").refine(isRealDay, "This day does not exist");

const electionFields = z.object({
  kind: ElectionKind,
  title: text(120).min(1),
  titleTe: optionalNull(120),
  candidateName: optionalNull(120),
  candidateNameTe: optionalNull(120),
  /** Left empty until the Election Commission announces it. */
  pollDate: day.nullish(),
  pollHours: optionalNull(60),
  note: optionalNull(600),
  noteTe: optionalNull(600),
  orgUnitIds: z.array(z.string().min(1)).min(1).max(60),
});
export const createElectionSchema = electionFields;
export type CreateElectionDto = z.infer<typeof createElectionSchema>;
export const updateElectionSchema = electionFields.partial().extend({ isActive: z.boolean().optional() });
export type UpdateElectionDto = z.infer<typeof updateElectionSchema>;

const emptyToNull = (v: unknown) => (v === "" ? null : v);
const contactFields = z.object({
  name: text(120).min(1),
  mobile: z.preprocess(emptyToNull, phoneSchema.nullish()),
  note: optionalNull(300),
  status: SupporterStatus,
  isOnRoll: z.boolean(),
  hasVoted: z.boolean(),
});
export const createElectionContactSchema = contactFields.extend({
  status: SupporterStatus.default("new"),
  isOnRoll: z.boolean().default(false),
  hasVoted: z.boolean().default(false),
  /** The person was told why the party keeps their details and said yes. */
  hasAgreed: z.literal(true),
});
export type CreateElectionContactDto = z.infer<typeof createElectionContactSchema>;
export const updateElectionContactSchema = contactFields.partial();
export type UpdateElectionContactDto = z.infer<typeof updateElectionContactSchema>;

export interface ElectionView {
  id: string;
  kind: ElectionKind;
  title: string;
  titleTe: string | null;
  candidateName: string | null;
  candidateNameTe: string | null;
  pollDate: string | null;
  pollHours: string | null;
  note: string | null;
  noteTe: string | null;
  isActive: boolean;
  areas: Array<{ id: string; name: string }>;
}

export interface ContactCounts {
  total: number;
  supporters: number;
  undecided: number;
  onRoll: number;
  voted: number;
}

export interface ElectionDetail extends ElectionView {
  /** MLC only: contacts this person added, and (for leaders) those of their whole area. */
  mine: ContactCounts | null;
  team: ContactCounts | null;
  /** By-election and local body only, for people with voter list access. */
  voters: { total: number; supporters: number; undecided: number; unmarked: number; voted: number } | null;
}

export interface ElectionContactView {
  id: string;
  name: string;
  mobile: string | null;
  note: string | null;
  status: SupporterStatus;
  isOnRoll: boolean;
  hasVoted: boolean;
  isMine: boolean;
  workerName: string;
}
