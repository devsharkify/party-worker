import { z } from "zod";
import {
  CreativeType,
  Language,
  ShareChannel,
  SocialAccountType,
  SocialPlatform,
  ConsentPurpose,
  DeviceTier,
  GrievanceStatus,
  OrgUnitType,
  Role,
} from "./enums";

/** RSVP status a worker can set for an event. */
export const RsvpStatus = z.enum(["going", "maybe", "no"]);
export type RsvpStatus = z.infer<typeof RsvpStatus>;

/** Indian phone: +91XXXXXXXXXX or a bare 10-digit number starting 6-9. */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^(\+91)?[6-9]\d{9}$/, "Enter a valid Indian mobile number")
  .transform((v) => (v.startsWith("+91") ? v : `+91${v}`));

export const otpCodeSchema = z.string().trim().regex(/^\d{4,6}$/, "Enter the OTP");

// --- Auth ---
export const requestOtpSchema = z.object({ phone: phoneSchema });
export type RequestOtpDto = z.input<typeof requestOtpSchema>;

export const verifyOtpSchema = z.object({
  phone: phoneSchema,
  code: otpCodeSchema,
  /** native clients identify themselves so the API returns the refresh token in the body */
  client: z.enum(["web", "native"]).default("web"),
});
export type VerifyOtpDto = z.input<typeof verifyOtpSchema>;

export const refreshSchema = z.object({
  refreshToken: z.string().optional(),
});
export type RefreshDto = z.infer<typeof refreshSchema>;

// --- Captions / language variants ---
export const captionVariantsSchema = z.record(Language, z.string().max(2200));
export type CaptionVariants = z.infer<typeof captionVariantsSchema>;

const captionSchema = z.string().trim().min(1).max(2200); // Instagram's limit
/** The digital team sends a post to all workers. */
export const sendToWorkersSchema = z.object({
  youtube: z.boolean().default(false),
  extraCaptions: z.array(captionSchema).max(5).optional(),
});
export type SendToWorkersDto = z.infer<typeof sendToWorkersSchema>;
/** The worker taps Post. */
export const approvePostSchema = z.object({
  caption: captionSchema,
  accountIds: z.array(z.string().min(1)).min(1).max(20),
});
export type ApprovePostDto = z.infer<typeof approvePostSchema>;

// --- Template designer zones ---
const hexColor = z.string().regex(/^#([0-9a-f]{6}|[0-9a-f]{8})$/i, "Use a colour like #0B1F3A");

export const templateZoneSchema = z.object({
  id: z.string().min(1).max(40),
  /**
   * photo/name/designation/booth are filled with the worker's own details;
   * leader is the party leader's photo, set once by HQ for every design;
   * media is a window for HQ's own video or picture (without one, it fills the whole design);
   * title is the headline of the post;
   * text/image/box/logo are the same for everyone; ai_label is required by law.
   */
  kind: z.enum(["photo", "name", "booth", "designation", "logo", "subtitle", "ai_label", "text", "image", "box", "leader", "media", "title"]),
  /** normalized 0..1 coordinates relative to the canvas */
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
  rotation: z.number().min(-180).max(180).default(0),
  /** largest text size in canvas pixels; long text shrinks to fit its box */
  fontSize: z.number().min(8).max(400).optional(),
  color: hexColor.optional(),
  /** another colour for the first line only, as on news cards */
  firstLineColor: hexColor.optional(),
  align: z.enum(["left", "center", "right"]).optional(),
  shape: z.enum(["rect", "circle"]).optional(),
  /** fixed words for "text" and "subtitle" */
  text: z.string().max(200).optional(),
  bold: z.boolean().optional(),
  shadow: z.boolean().optional(),
  background: hexColor.optional(),
  /** fade the background from see-through (top) to full colour (bottom) */
  fade: z.boolean().optional(),
  /** second colour: the background runs from `background` (left) to this (right) */
  backgroundTo: hexColor.optional(),
  /** sun rays over the background, as on printed flex banners */
  rays: hexColor.optional(),
  /** outline around the letters */
  strokeColor: hexColor.optional(),
  strokeWidth: z.number().min(0).max(40).optional(),
  /** slanted top and bottom: the share of the height by which the right side sits higher */
  slant: z.number().min(0).max(0.5).optional(),
  /** corner rounding, 0 = square, 1 = fully round */
  radius: z.number().min(0).max(1).optional(),
  borderColor: hexColor.optional(),
  borderWidth: z.number().min(0).max(60).optional(),
  opacity: z.number().min(0.05).max(1).optional(),
  /** storage key of an uploaded picture, for "image" */
  imageKey: z.string().max(300).optional(),
  /** show the whole picture instead of filling the box */
  contain: z.boolean().optional(),
});
/** `imageUrl` is added by the server when reading; it is never stored. */
export type TemplateZone = z.infer<typeof templateZoneSchema> & { imageUrl?: string };

const CANVAS_SIDE = z.number().int().min(320).max(2160);

export const createTemplateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  canvasWidth: CANVAS_SIDE.default(1080),
  canvasHeight: CANVAS_SIDE.default(1920),
  zones: z.array(templateZoneSchema).min(1).max(40),
});
export type CreateTemplateDto = z.infer<typeof createTemplateSchema>;

export const setLeaderPhotoSchema = z.object({ imageKey: z.string().min(1).max(300).nullable() });
export type SetLeaderPhotoDto = z.infer<typeof setLeaderPhotoSchema>;

// --- Creatives ---
export const createCreativeSchema = z.object({
  title: z.string().min(1),
  type: CreativeType,
  /** key in StorageProvider for the HQ source asset */
  sourceKey: z.string().min(1),
  templateId: z.string().optional(),
  captionVariants: captionVariantsSchema,
  languages: z.array(Language).min(1).default(["te"]),
  /** target org subtree this is published to (null = whole org) */
  targetOrgUnitId: z.string().optional(),
  /** seconds; set for type=video */
  videoDurationSec: z.number().int().positive().optional(),
  /** optional poster/thumbnail key (extracted frame for videos) */
  thumbnailKey: z.string().optional(),
});
export type CreateCreativeDto = z.infer<typeof createCreativeSchema>;

export const publishCreativeSchema = z.object({
  creativeId: z.string(),
  mcmcCertId: z.string().optional(),
});
export type PublishCreativeDto = z.infer<typeof publishCreativeSchema>;

// --- Profile ---
// NOTE: designation is intentionally NOT self-editable — it is assigned by a
// leader/admin (onboard, roster, or bulk import).
export const updateProfileSchema = z.object({
  name: z.string().min(1).optional(),
  photoKey: z.string().optional(),
  preferredLanguage: Language.optional(),
  constituency: z.string().min(1).optional(),
  area: z.string().min(1).optional(),
});
export type UpdateProfileDto = z.infer<typeof updateProfileSchema>;

// --- Personalized render (reported by device) ---
export const reportRenderSchema = z.object({
  creativeId: z.string(),
  deviceTier: DeviceTier,
  cachedUrl: z.string().optional(),
  /** true when the device could not render and used the server fallback */
  usedServerFallback: z.boolean().default(false),
});
export type ReportRenderDto = z.infer<typeof reportRenderSchema>;

// --- Sharing ---
export const shareIntentSchema = z.object({
  creativeId: z.string(),
  /** optional at prepare time; the real channel is reported on confirm */
  channel: ShareChannel.optional(),
});
export type ShareIntentDto = z.infer<typeof shareIntentSchema>;

export const shareConfirmSchema = z.object({
  shareEventId: z.string(),
  channel: ShareChannel,
});
export type ShareConfirmDto = z.infer<typeof shareConfirmSchema>;

// --- Social accounts ---
export const connectSocialSchema = z.object({
  platform: SocialPlatform,
  type: SocialAccountType,
});
export type ConnectSocialDto = z.infer<typeof connectSocialSchema>;

// --- Consent (DPDP) ---
export const consentSchema = z.object({
  purpose: ConsentPurpose,
  granted: z.boolean(),
});
export type ConsentDto = z.infer<typeof consentSchema>;

export const ageGateSchema = z.object({
  isAdult: z.literal(true, {
    errorMap: () => ({ message: "You must confirm you are 18 or older" }),
  }),
});

// --- Payments ---
export const startMembershipSchema = z.object({
  amountInr: z.number().int().positive().optional(),
});
export type StartMembershipDto = z.infer<typeof startMembershipSchema>;

// --- Events ---
export const rsvpEventSchema = z.object({
  status: RsvpStatus,
});
export type RsvpEventDto = z.infer<typeof rsvpEventSchema>;

export const checkInEventSchema = z.object({
  /** the event's QR token; in the demo the screen posts the event's own token */
  qrToken: z.string().min(1),
  /** device GPS — used for geo-fence validation when the event has coordinates */
  lat: z.number().optional(),
  lng: z.number().optional(),
  /** Storage key for an event proof photo (optional; triggers collage when 3+ photos exist) */
  photoKey: z.string().optional(),
});
export type CheckInEventDto = z.infer<typeof checkInEventSchema>;

// --- Grievances ---
export const createGrievanceSchema = z.object({
  title: z.string().min(1).max(140),
  description: z.string().max(2000).optional(),
  citizenName: z.string().max(120).optional(),
  citizenPhone: z.string().max(20).optional(),
  location: z.string().max(200).optional(),
  /** Storage key for an attached photo (from /creatives/upload or /media/upload) */
  photoKey: z.string().optional(),
  /** GPS coordinates of the incident */
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});
export type CreateGrievanceDto = z.infer<typeof createGrievanceSchema>;

/** Admin update of a grievance's workflow status. */
export const updateGrievanceStatusSchema = z.object({
  status: GrievanceStatus,
});
export type UpdateGrievanceStatusDto = z.infer<typeof updateGrievanceStatusSchema>;

// --- Admin: event creation ---
/** ISO datetime accepted as a string; coerced to Date server-side. */
export const createEventSchema = z.object({
  title: z.string().min(1).max(160),
  description: z.string().max(2000).optional(),
  /** ISO-8601 timestamp of when the event starts */
  startsAt: z.string().datetime({ offset: true }),
  location: z.string().max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  /** org subtree this event belongs to (null = whole org) */
  orgUnitId: z.string().optional(),
});
export type CreateEventDto = z.infer<typeof createEventSchema>;

/** Partial update for an event (all fields optional). */
export const updateEventSchema = createEventSchema.partial().extend({
  // null clears the field
  description: z.string().max(2000).nullable().optional(),
  location: z.string().max(200).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  orgUnitId: z.string().min(1).nullable().optional(),
});
export type UpdateEventDto = z.infer<typeof updateEventSchema>;

// --- Org hierarchy management (leaders build their own subtree) ---
/** Create a child org unit (a new "audience" / team) under a parent. */
export const createOrgUnitSchema = z.object({
  name: z.string().min(1).max(120),
  type: OrgUnitType,
  parentId: z.string().min(1),
});
export type CreateOrgUnitDto = z.infer<typeof createOrgUnitSchema>;

/** A leader onboards a member (worker or sub-leader) into a unit they manage. */
export const onboardMemberSchema = z.object({
  name: z.string().min(1).max(120),
  phone: phoneSchema,
  role: Role,
  orgUnitId: z.string().min(1),
  designation: z.string().max(120).optional(),
});
export type OnboardMemberDto = z.infer<typeof onboardMemberSchema>;

// --- Bulk member import (Excel/CSV uploaded by HQ/state admin) ---
export const importMemberRowSchema = z.object({
  name: z.string().min(1),
  phone: z.string().min(10),
  /** Division / constituency / unit name — matched case-insensitively. */
  orgUnitName: z.string().min(1),
  designation: z.string().optional(),
});
export const importMembersSchema = z.object({
  rows: z.array(importMemberRowSchema).min(1).max(2000),
});
export type ImportMemberRow = z.infer<typeof importMemberRowSchema>;
export type ImportMembersDto = z.infer<typeof importMembersSchema>;
export interface ImportRowResult {
  phone: string;
  name: string;
  status: "created" | "updated" | "failed";
  reason?: string;
}
export interface ImportMembersResult {
  created: number;
  updated: number;
  failed: number;
  results: ImportRowResult[];
}

// --- Pagination ---
export const paginationSchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type PaginationDto = z.infer<typeof paginationSchema>;

// --- Admin user management ---
export const adminUpdateUserSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  role: Role.optional(),
  orgUnitId: z.string().min(1).optional(),
  designation: z.string().max(120).nullable().optional(),
});
export type AdminUpdateUserDto = z.infer<typeof adminUpdateUserSchema>;

// --- Worker skill profile ---
export const VALID_SKILLS = [
  "social_media",
  "speaking",
  "data_entry",
  "driving",
  "canvassing",
  "design",
  "video_editing",
  "photography",
  "event_management",
  "translation",
] as const;
export type WorkerSkill = (typeof VALID_SKILLS)[number];

export const VALID_AVAILABILITIES = ["full_time", "weekends", "evenings", "flexible"] as const;
export type WorkerAvailability = (typeof VALID_AVAILABILITIES)[number];

export const upsertWorkerProfileSchema = z.object({
  skills: z
    .array(z.enum(VALID_SKILLS))
    .max(10, "At most 10 skills")
    .optional(),
  languages: z
    .array(z.string().min(1).max(40))
    .max(10, "At most 10 languages")
    .optional(),
  availability: z.enum(VALID_AVAILABILITIES).optional(),
  bio: z.string().max(500).nullable().optional(),
});
export type UpsertWorkerProfileDto = z.infer<typeof upsertWorkerProfileSchema>;

// --- Admin news management ---
/** http(s) only: these links are opened by every worker and on a public page. */
export const httpUrlSchema = z
  .string()
  .url()
  .max(2000)
  .refine((u) => /^https?:\/\//i.test(u), "Must be an http(s) link");

export const adminCreateNewsSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().min(1),
  imageUrl: httpUrlSchema.nullable().optional(),
  sourceUrl: httpUrlSchema.nullable().optional(),
  orgUnitId: z.string().min(1).optional(),
});
export type AdminCreateNewsDto = z.infer<typeof adminCreateNewsSchema>;
