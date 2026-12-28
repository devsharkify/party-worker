import { z } from "zod";

/** Optional free text: trimmed, capped, and an empty string counts as "not given". */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || undefined);

/** Any date string JavaScript can read; services turn it into a Date. */
export const dateString = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), "Must be a valid date");

export const futureDateString = dateString.refine(
  (s) => Date.parse(s) > Date.now(),
  "Must be in the future",
);
