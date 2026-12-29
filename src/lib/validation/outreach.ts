import { z } from "zod";

const written = (max: number, empty: string) =>
  z
    .string()
    .trim()
    .min(1, empty)
    .max(max, `Use ${max.toLocaleString("en-US")} characters or fewer.`);

export const noteSchema = z.object({ body: written(2000, "Write a note first.") });
export const disputeSchema = z.object({ reason: written(1000, "Say what is wrong.") });
export const decisionSchema = z.object({
  message: written(500, "Write a short message for the customer."),
});
