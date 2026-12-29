"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { candidateSchema, decisionSchema, describeSchema, evidenceSchema } from "@/lib/validation/identity";

/** Returned only when nothing was done. */
export interface IdentityProblem {
  error: string;
  fields?: Record<string, string>;
}

const version = z.iso.datetime({ offset: true });
const BAD = { error: "Nothing was changed. Reload the page and try again." };
const FAILED = { error: "Nothing was changed. Try again in a minute." };
const REASONS: Record<string, string> = {
  stale: "Nothing was changed. This has changed since you opened it. Reload the page.",
  removed: "Nothing was changed. The permit was removed.",
  exists: "Nothing was changed. That business is already listed for this permit.",
  unsupported:
    "Not confirmed. Add an outside source that places this business at the address, including the suite or unit. The permit's own words don't count.",
  has_members: "Nothing was changed. Other records are merged into that one. Keep it, or undo those merges first.",
};

function fieldProblems(error: z.ZodError): IdentityProblem {
  return {
    error: "Check the fields marked below.",
    fields: Object.fromEntries(error.issues.toReversed().map((i) => [String(i.path[0]), i.message])),
  };
}

function finish(failed: unknown, status: string | null): IdentityProblem | undefined {
  if (failed) return FAILED;
  if (status !== "saved") return { error: REASONS[status ?? ""] ?? FAILED.error };
  // Identity shows on the research screens, the queue and the review page.
  revalidatePath("/admin", "layout");
}

export async function addCandidate(permitId: unknown, values: unknown): Promise<IdentityProblem | undefined> {
  await requireAdmin();
  const id = z.uuid().safeParse(permitId);
  const parsed = candidateSchema.safeParse(values);
  if (!id.success) return BAD;
  if (!parsed.success) return fieldProblems(parsed.error);
  const { businessId, ...rest } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_business_candidate", {
    p_permit_id: id.data,
    // The generated type leaves out that the function accepts no business.
    p_business_id: (businessId || null) as string,
    p_values: rest,
  });
  return finish(error, (data as { status?: string } | null)?.status ?? null);
}

export async function addEvidence(candidateId: unknown, values: unknown): Promise<IdentityProblem | undefined> {
  await requireAdmin();
  const id = z.uuid().safeParse(candidateId);
  const parsed = evidenceSchema.safeParse(values);
  if (!id.success) return BAD;
  if (!parsed.success) return fieldProblems(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_identity_evidence", { p_candidate_id: id.data, p_values: parsed.data });
  if (error?.code === "23514") {
    return { error: "Check the fields marked below.", fields: { observedOn: "The date can't be in the future." } };
  }
  return finish(error, data);
}

export async function decideCandidate(
  candidateId: unknown,
  seen: unknown,
  values: unknown,
): Promise<IdentityProblem | undefined> {
  await requireAdmin();
  const target = z.object({ id: z.uuid(), seen: version }).safeParse({ id: candidateId, seen });
  const parsed = decisionSchema.safeParse(values);
  if (!target.success) return BAD;
  if (!parsed.success) return fieldProblems(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("decide_business_candidate", {
    p_candidate_id: target.data.id,
    p_version: target.data.seen,
    p_status: parsed.data.status,
    p_role: parsed.data.role,
    p_note: parsed.data.note,
  });
  return finish(error, data);
}

export async function describeBusiness(
  businessId: unknown,
  seen: unknown,
  values: unknown,
): Promise<IdentityProblem | undefined> {
  await requireAdmin();
  const target = z.object({ id: z.uuid(), seen: version }).safeParse({ id: businessId, seen });
  const parsed = describeSchema.safeParse(values);
  if (!target.success) return BAD;
  if (!parsed.success) return fieldProblems(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("describe_business", {
    p_id: target.data.id,
    p_version: target.data.seen,
    p_values: parsed.data,
  });
  return finish(error, data);
}

const two = z.object({ first: z.uuid(), second: z.uuid() });

export async function mergeBusinesses(ids: unknown, values: unknown): Promise<IdentityProblem | undefined> {
  await requireAdmin();
  const pair = two.safeParse(ids);
  const keep = z.object({ keep: z.uuid() }).safeParse(values);
  if (!pair.success || !keep.success) return BAD;
  const { first, second } = pair.data;
  if (keep.data.keep !== first && keep.data.keep !== second) return BAD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("merge_businesses", {
    p_from: keep.data.keep === first ? second : first,
    p_into: keep.data.keep,
  });
  return finish(error, data);
}

export async function markDifferent(ids: unknown): Promise<IdentityProblem | undefined> {
  await requireAdmin();
  const pair = two.safeParse(ids);
  if (!pair.success) return BAD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_businesses_different", {
    p_a: pair.data.first,
    p_b: pair.data.second,
  });
  return finish(error, data);
}

export async function unmergeBusiness(businessId: unknown): Promise<IdentityProblem | undefined> {
  await requireAdmin();
  const id = z.uuid().safeParse(businessId);
  if (!id.success) return BAD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("unmerge_business", { p_id: id.data });
  return finish(error, data);
}
