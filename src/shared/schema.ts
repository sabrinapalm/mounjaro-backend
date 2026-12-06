import { z } from "zod";

export const MAX_SIDE_EFFECTS = 20;

export const sideEffectSchema = z.enum([
  "nausea",
  "fatigue",
  "headache",
  "constipation",
  "diarrhea",
  "stomach_pain",
  "injection_site_reaction",
  "reduced_appetite",
  "heartburn",
  "other",
]);

export type SideEffect = z.infer<typeof sideEffectSchema>;

export const injectionSiteSchema = z.enum([
  "abdomen_left",
  "abdomen_right",
  "left_thigh",
  "right_thigh",
  "left_upper_arm",
  "right_upper_arm",
  "other",
]);

export type InjectionSite = z.infer<typeof injectionSiteSchema>;

export const checkInLevelSchema = z.coerce.number().int().min(1).max(5);

export type CheckInLevel = z.infer<typeof checkInLevelSchema>;

export const optionalTrimmedString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .transform((value) => (value.length > 0 ? value : undefined))
    .optional();
