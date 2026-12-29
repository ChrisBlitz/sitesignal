"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { assessmentSchema, attemptSchema, numbersSchema, recordSchema } from "@/lib/validation/verification";
import { VALUE_TAGS } from "@/lib/verification/status";
import { BAD, FAILED, fieldProblems, FUTURE, outcome, type Problem } from "../research/action-results";

const REASONS = { removed: "Nothing was changed. The permit was removed." };

export async function recordCheck(permitId: unknown, values: unknown): Promise<Problem | undefined> {
  await requireAdmin();
  const id = z.uuid().safeParse(permitId);
  const parsed = recordSchema.safeParse(values);
  if (!id.success) return BAD;
  if (!parsed.success) return fieldProblems(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_verification", { p_permit_id: id.data, p_values: parsed.data });
  // Everything else the database refuses is checked above, apart from the date.
  if (error?.code === "23514") return FUTURE;
  return outcome(error, data, REASONS);
}

export async function recordAttempt(permitId: unknown, values: unknown): Promise<Problem | undefined> {
  await requireAdmin();
  const id = z.uuid().safeParse(permitId);
  const parsed = attemptSchema.safeParse(values);
  if (!id.success) return BAD;
  if (!parsed.success) return fieldProblems(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_verification", {
    p_permit_id: id.data,
    p_values: { ...parsed.data, dimension: "attempt", outcome: "unable" },
  });
  if (error?.code === "23514") return FUTURE;
  return outcome(error, data, REASONS);
}

export async function assessValue(permitId: unknown, values: Record<string, string>): Promise<Problem | undefined> {
  await requireAdmin();
  const id = z.uuid().safeParse(permitId);
  const parsed = assessmentSchema.safeParse({
    ...values,
    tags: Object.keys(VALUE_TAGS).filter((tag) => values[`tag_${tag}`] === "on"),
  });
  if (!id.success) return BAD;
  if (!parsed.success) {
    const problem = fieldProblems(parsed.error);
    // There is no one field for the tags to mark.
    if (problem.fields?.tags) return { error: "Choose at least one judgement." };
    return problem;
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("assess_value", { p_permit_id: id.data, p_values: parsed.data });
  return outcome(error, data, REASONS);
}

export async function queuePermits(values: Record<string, string>): Promise<Problem | undefined> {
  await requireAdmin();
  const parsed = numbersSchema.safeParse(values.numbers);
  if (!parsed.success) return { error: "Check the field marked below.", fields: { numbers: parsed.error.issues[0].message } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("queue_for_verification", { p_numbers: parsed.data });
  if (error) return FAILED;
  revalidatePath("/admin/verification", "layout");
  const result = data as { added: number; already: number; missing: string[] };
  if (result.missing.length) {
    return {
      error: `Added ${result.added}, already listed ${result.already}. No permit has these numbers: ${result.missing.join(", ")}.`,
    };
  }
}
