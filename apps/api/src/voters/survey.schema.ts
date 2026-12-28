import { z } from "zod";
import { optionalText } from "../common/zod-fields";

/** A house-to-house survey. Unknown fields are dropped; empty answers become "not given". */
export const surveySchema = z.object({
  /** Chosen by the phone, so a survey sent twice is saved once. */
  clientId: z.string().uuid().optional(),
  /** When the visit happened; surveys saved without signal arrive later. */
  visitedAt: z.coerce.date().optional().catch(undefined),
  boothId: optionalText(60),
  voterId: optionalText(60),
  householdName: z.string().trim().min(1).max(200),
  mobile: optionalText(20),
  address: optionalText(500),
  religion: optionalText(80),
  caste: optionalText(80),
  familyMembersCount: z.coerce.number().int().min(1).max(100).catch(1),
  familyDetails: z.array(z.record(z.union([z.string().max(200), z.number(), z.boolean(), z.null()]))).max(50).optional(),
  knowsLocalLeader: z.boolean().nullish(),
  currentPartySupport: optionalText(80),
  supportLevel: optionalText(80),
  servicesReceived: optionalText(1000),
  incomeRange: optionalText(80),
  mainOccupation: optionalText(120),
  housingType: optionalText(80),
  issues: optionalText(2000),
  latitude: z.number().min(-90).max(90).nullish(),
  longitude: z.number().min(-180).max(180).nullish(),
});
