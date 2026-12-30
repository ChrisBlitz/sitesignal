"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

const reason = z.string().trim().min(1, "Say why.").max(500, "Use 500 characters or fewer.");

/** Turns automatic matching on or off. */
export async function setAutoMatching(input: unknown, values: unknown) {
  await requireAdmin();
  const target = z.object({ enabled: z.boolean() }).safeParse(input);
  if (!target.success) return { error: "Nothing was changed. Reload the page and try again." };
  const why = z.object({ reason }).safeParse(values);
  if (!why.success) {
    return { error: "Check the field marked below.", fields: { reason: why.error.issues[0].message } };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_auto_matching", {
    p_enabled: target.data.enabled,
    p_reason: why.data.reason,
  });
  if (error) return { error: "Nothing was changed. Try again in a minute." };
  revalidatePath("/admin", "layout");
  return undefined;
}
