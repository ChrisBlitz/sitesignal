"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { introSchema } from "@/lib/validation/reports";

export async function saveIntro(input: unknown, values: unknown) {
  await requireAdmin();
  const target = z.object({ companyId: z.uuid(), version: z.int().min(0) }).safeParse(input);
  if (!target.success) return { error: "Nothing was saved. Reload the page and try again." };
  const parsed = introSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_report_intro", {
    p_company_id: target.data.companyId,
    p_version: target.data.version,
    p_intro: parsed.data.intro,
  });
  if (error) return { error: "Nothing was saved. Try again in a minute." };
  if (data === "stale") {
    return {
      error:
        "Nothing was saved. Someone else changed the introduction. Copy yours, reload the page and try again.",
    };
  }
  if (data !== "saved") return { error: "Nothing was saved. That company no longer exists." };
  revalidatePath(`/admin/reports/${target.data.companyId}`);
  return { saved: true };
}
