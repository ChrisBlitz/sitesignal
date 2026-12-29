"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { permitSchema, type Permit } from "@/lib/validation/permit";
import { isBlank } from "@/lib/validation/text";

const INVALID = { error: "Check the form and try again." };

const columns = (permit: Permit) => ({
  permit_number: permit.permitNumber,
  issuing_authority_id: permit.issuingAuthorityId,
  address: permit.address,
  city: permit.city,
  county_id: permit.countyId,
  project_type: permit.projectType,
  issue_date: permit.issueDate,
  applicant: permit.applicant,
  description: permit.description,
  source_url: permit.sourceUrl,
});

function saveError(code: string, permit: Permit): string {
  if (code === "23505") {
    return `That authority's permit ${permit.permitNumber} is already added.`;
  }
  if (code === "23514") return "Not saved. Check that the authority covers the county you chose.";
  return "Couldn't save the permit. Try again in a minute.";
}

export async function addPermit(input: unknown): Promise<{ error: string }> {
  await requireAdmin();
  const parsed = permitSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  const permit = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("permits")
    .insert(columns(permit))
    .select("id")
    .single();

  if (error) return { error: saveError(error.code, permit) };

  // The sidebar shows the permit count.
  revalidatePath("/admin", "layout");
  redirect(`/admin/permits/${data.id}?added=1`);
}

/**
 * `version` is the permit's `updated_at` when the form was opened, so one admin
 * can't silently overwrite another's change. Only New permits can be updated;
 * the database enforces that and records the history.
 */
export async function updatePermit(
  id: unknown,
  version: unknown,
  input: unknown,
): Promise<{ error: string }> {
  await requireAdmin();
  const target = z.object({ id: z.uuid(), version: z.iso.datetime({ offset: true }) }).safeParse({ id, version });
  const parsed = permitSchema.safeParse(input);
  if (!target.success || !parsed.success) return INVALID;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("permits")
    .update(columns(parsed.data))
    .eq("id", target.data.id)
    .eq("updated_at", target.data.version)
    .select("id");

  if (error) return { error: saveError(error.code, parsed.data) };
  if (!data.length) {
    return {
      error:
        "Not saved. Someone else changed this permit, or research on it has started. Reload the page to see it as it is now.",
    };
  }

  revalidatePath("/admin/permits", "layout");
  redirect(`/admin/permits/${target.data.id}?saved=1`);
}

const reasonSchema = z
  .string()
  .trim()
  .max(500)
  .refine((value) => !isBlank(value));
const versionSchema = z.object({ id: z.uuid(), version: z.iso.datetime({ offset: true }) });

/** For permits past New. The database records the old and new values with the reason. */
export async function correctPermit(
  id: unknown,
  version: unknown,
  input: unknown,
  reason: unknown,
): Promise<{ error: string }> {
  await requireAdmin();
  const target = versionSchema.safeParse({ id, version });
  const parsed = permitSchema.safeParse(input);
  const why = reasonSchema.safeParse(reason);
  if (!why.success) return { error: "Say why the record is being corrected, in up to 500 characters." };
  if (!target.success || !parsed.success) return INVALID;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("correct_permit", {
    p_id: target.data.id,
    p_version: target.data.version,
    p_reason: why.data,
    p_values: columns(parsed.data),
  });

  if (error) return { error: saveError(error.code, parsed.data) };
  if (data === "unchanged") return { error: "Nothing was changed." };
  if (data !== "corrected") {
    return { error: "Not saved. Someone else changed this permit. Reload the page to see it as it is now." };
  }

  revalidatePath("/admin/permits", "layout");
  redirect(`/admin/permits/${target.data.id}?corrected=1`);
}

/** Removes still-New imported permits: one permit, or everything left of one import. */
export async function removeImported(
  target: unknown,
  reason: unknown,
): Promise<{ error: string } | { removed: number }> {
  await requireAdmin();
  const which = z
    .union([z.object({ importId: z.uuid() }), z.object({ permitId: z.uuid() })])
    .safeParse(target);
  const why = reasonSchema.safeParse(reason);
  if (!why.success) return { error: "Give a reason, in up to 500 characters." };
  if (!which.success) return INVALID;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remove_imported_permits", {
    p_reason: why.data,
    ...("importId" in which.data
      ? { p_import_id: which.data.importId }
      : { p_permit_id: which.data.permitId }),
  });
  if (error) return { error: "Nothing was removed. Try again in a minute." };
  if (!data) return { error: "Nothing was removed: no permit here is still New." };

  revalidatePath("/admin", "layout");
  return { removed: data };
}

/** Closes a flagged county change. The permit itself is changed only by editing it. */
export async function reviewCountyChange(id: unknown): Promise<{ error: string } | { reviewed: true }> {
  await requireAdmin();
  const target = z.uuid().safeParse(id);
  if (!target.success) return INVALID;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("review_county_change", { p_id: target.data });
  if (error) return { error: "Not saved. Try again in a minute." };

  revalidatePath("/admin", "layout");
  // False means someone else got there first, which leaves it reviewed all the same.
  return data ? { reviewed: true } : { error: "Someone already reviewed this." };
}
