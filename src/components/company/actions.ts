"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCompanyUser } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { companySettingsSchema, type CompanySettings } from "@/lib/validation/company";

export type SaveResult = { ok: true; values: CompanySettings } | { ok: false; error: string };

const FAILED = { ok: false, error: "Nothing was saved. Try again in a minute." } as const;

/** Saves the signed-in user's own company. The database works out which one that is. */
export async function saveCompany(input: unknown, version: unknown): Promise<SaveResult> {
  await requireCompanyUser();
  const parsed = companySettingsSchema.safeParse(input);
  const seen = z.iso.datetime({ offset: true }).safeParse(version);
  if (!parsed.success || !seen.success) {
    return { ok: false, error: "Nothing was saved. Check the fields and try again." };
  }

  const values = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_company_settings", {
    p_version: seen.data,
    p_name: values.name,
    p_website: values.website,
    p_phone: values.phone,
    p_employee_range: values.employeeRange,
    p_counties: values.counties,
    p_waitlist: values.waitlist,
    p_specialties: values.specialties,
  });
  if (error) return FAILED;
  if (data === "stale") {
    return {
      ok: false,
      error:
        "Nothing was saved. Your company was changed somewhere else since you opened this page. Reload the page.",
    };
  }
  // The company name is in the sidebar, and the status is on the admin screens.
  revalidatePath("/", "layout");
  return { ok: true, values };
}
