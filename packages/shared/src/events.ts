import { z } from "zod";
import type { EventItem } from "./types";

export const GUEST_STATUSES = ["invited", "coming", "not_coming"] as const;
export type GuestStatus = (typeof GUEST_STATUSES)[number];

/** Hours a leader must wait before reminding the same area about the same event again. */
export const EVENT_INVITE_GAP_HOURS = 24;
/** Per leader and 24 hours, whichever areas they use: new events, and events they send invitations for. */
export const MAX_LEADER_EVENTS_PER_DAY = 5;
export const MAX_LEADER_INVITES_PER_DAY = 5;
/** Check-ins that earn points, per person and 24 hours. */
export const MAX_PAID_CHECK_INS_PER_DAY = 2;
export const MAX_EVENT_POSTS = 20;
const CHECK_IN_OPENS_BEFORE_MS = 3 * 3600_000;
const CHECK_IN_CLOSES_AFTER_MS = 24 * 3600_000;

/** Check-in earns points, so it is only possible around the event itself. */
export function isCheckInOpen(startsAt: string | Date, now = Date.now()): boolean {
  const start = new Date(startsAt).getTime();
  return now >= start - CHECK_IN_OPENS_BEFORE_MS && now <= start + CHECK_IN_CLOSES_AFTER_MS;
}

export const MAX_EVENT_GUESTS = 200;
export const MAX_EVENT_TASKS = 100;

const text = (max: number) => z.string().trim().min(1).max(max);

export const addEventGuestSchema = z.object({
  name: text(120),
  part: text(80).optional(),
  phone: z.string().trim().regex(/^\+?[0-9 -]{10,16}$/, "Enter a valid mobile number.").optional(),
});
export type AddEventGuestDto = z.infer<typeof addEventGuestSchema>;

export const updateEventGuestSchema = z.object({ status: z.enum(GUEST_STATUSES) });
export type UpdateEventGuestDto = z.infer<typeof updateEventGuestSchema>;

export const addEventTaskSchema = z.object({ title: text(160), owner: text(80).optional() });
export type AddEventTaskDto = z.infer<typeof addEventTaskSchema>;

export const updateEventTaskSchema = z.object({ done: z.boolean() });
export type UpdateEventTaskDto = z.infer<typeof updateEventTaskSchema>;

export const addEventPostSchema = z.object({
  title: text(200),
  body: text(3000),
  /** from POST /creatives/upload */
  imageKey: z.string().min(1).max(500).optional(),
});
export type AddEventPostDto = z.infer<typeof addEventPostSchema>;

export interface EventGuest {
  id: string;
  name: string;
  part: string | null;
  /** only leaders who manage the event receive it */
  phone: string | null;
  status: GuestStatus;
}

export interface EventTask {
  id: string;
  title: string;
  owner: string | null;
  done: boolean;
}

export interface EventPost {
  id: string;
  title: string;
  body: string;
  imageUrl: string | null;
  publishedAt: string;
}

/** A finished event, for the "Conducted" list. */
export interface PastEventItem extends EventItem {
  photoUrls: string[];
}

export interface EventDetail extends PastEventItem {
  /** Leaders see everyone; the team sees only guests who said yes. */
  guests: EventGuest[];
  /** Leaders only; empty for the team. */
  tasks: EventTask[];
  posts: EventPost[];
  /** people in the area who get the invitation */
  invitedCount: number;
  invitedAt: string | null;
}
