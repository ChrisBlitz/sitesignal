import { z } from "zod";

/** Optional. Left empty, the report has no introduction. */
export const introSchema = z.object({
  intro: z.string().trim().max(1000, "Use 1,000 characters or fewer."),
});

export const resolutionSchema = z.object({
  note: z
    .string()
    .trim()
    .min(1, "Say how you checked.")
    .max(500, "Use 500 characters or fewer."),
});
