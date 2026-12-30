import { z } from "zod";

const written = (max: number, empty: string) =>
  z
    .string()
    .trim()
    .min(1, empty)
    .max(max, `Use ${max.toLocaleString("en-US")} characters or fewer.`);

export const noteSchema = z.object({ body: written(2000, "Write a note first.") });
export const PROBLEMS = {
  phone: "Wrong phone number",
  email: "Wrong email address",
  moved: "Business no longer at the address",
  suite: "Wrong suite",
  duplicate: "Duplicate business",
  irrelevant: "Not a cleaning opportunity",
  other: "Something else",
} as const;

/** The kind of problem travels in the text, so the admin and the customer both read it. */
export const disputeSchema = z
  .object({
    problem: z.enum(Object.keys(PROBLEMS) as [keyof typeof PROBLEMS, ...(keyof typeof PROBLEMS)[]]).default("other"),
    reason: written(950, "Say what is wrong."),
  })
  .transform(({ problem, reason }) => ({
    reason: problem === "other" ? reason : `${PROBLEMS[problem]}: ${reason}`,
  }));
export const decisionSchema = z.object({
  message: written(500, "Write a short message for the customer."),
});
