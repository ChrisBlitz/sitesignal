"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { permitSchema } from "@/lib/validation/permit";

export async function addPermit(input: unknown): Promise<{ error: string }> {
  await requireAdmin();
  const parsed = permitSchema.safeParse(input);
  if (!parsed.success) return { error: "Check the form and try again." };
  const permit = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("permits")
    .insert({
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
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { error: `${permit.issuingAuthority} permit ${permit.permitNumber} is already added.` };
    }
    return { error: "Couldn't save the permit. Try again in a minute." };
  }

  // The sidebar shows the permit count.
  revalidatePath("/admin", "layout");
  redirect(`/admin/permits/${data.id}?added=1`);
}
