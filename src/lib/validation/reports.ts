import { z } from "zod";

/** Optional. Left empty, the report has no introduction. */
export const introSchema = z.object({
  intro: z.string().trim().max(1000, "Use 1,000 characters or fewer."),
});

const said = (empty: string) =>
  z.string().trim().min(1, empty).max(500, "Use 500 characters or fewer.");

export const resolutionSchema = z.object({
  note: said("Say what happened."),
  evidence: said("Say how you checked."),
});

export const reasonSchema = z.object({ reason: said("Say why.") });
