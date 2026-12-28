"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { permitSchema, type Permit } from "@/lib/validation/permit";

const INVALID = { error: "Check the form and try again." };

const columns = (permit: Permit) => ({
  permit_number: permit.permitNumber,
  issuing_authority: permit.issuingAuthority,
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
    return `${permit.issuingAuthority} permit ${permit.permitNumber} is already added.`;
  }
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
