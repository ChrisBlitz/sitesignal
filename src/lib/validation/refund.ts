import { z } from "zod";
import { isBlank } from "@/lib/validation/text";

const required = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .refine((value) => !isBlank(value), message);

/** Closing by hand a refund the app can't send. */
export const settleSchema = z.object({
  note: required(500, "Say how this was settled."),
  reference: required(200, "Give a reference, such as a Stripe or bank transaction id."),
});
