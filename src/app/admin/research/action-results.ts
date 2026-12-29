/** What the research screens' actions return. Not itself a server action. */
import { revalidatePath } from "next/cache";
import { z } from "zod";

/** Returned only when nothing was done. */
export interface Problem {
  error: string;
  fields?: Record<string, string>;
}

export const version = z.iso.datetime({ offset: true });
export const BAD = { error: "Nothing was changed. Reload the page and try again." };
export const FAILED = { error: "Nothing was changed. Try again in a minute." };
export const FUTURE: Problem = {
  error: "Check the fields marked below.",
  fields: { observedOn: "The date can't be in the future." },
};

export function fieldProblems(error: z.ZodError): Problem {
  return {
    error: "Check the fields marked below.",
    fields: Object.fromEntries(error.issues.toReversed().map((i) => [String(i.path[0]), i.message])),
  };
}

export function outcome(failed: unknown, status: string | null, reasons: Record<string, string>): Problem | undefined {
  if (failed) return FAILED;
  if (status !== "saved") return { error: reasons[status ?? ""] ?? FAILED.error };
  // It shows on the research screens, the queues and the review page.
  revalidatePath("/admin", "layout");
}
