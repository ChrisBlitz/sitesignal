"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { decisionSchema } from "@/lib/validation/outreach";

export async function decideDispute(input: unknown, values: unknown) {
  await requireAdmin();
  const target = z
    .object({ id: z.uuid(), outcome: z.enum(["confirmed", "rejected"]) })
    .safeParse(input);
  if (!target.success) return { error: "Nothing was changed. Reload the page and try again." };
  const parsed = decisionSchema.safeParse(values);
  if (!parsed.success) {
    return {
      error: "Check the fields marked below.",
      fields: { message: parsed.error.issues[0].message },
    };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("decide_dispute", {
    p_dispute_id: target.data.id,
    p_outcome: target.data.outcome,
    p_message: parsed.data.message,
  });
  if (error) return { error: "Nothing was changed. Try again in a minute." };
  revalidatePath("/admin", "layout");
  if (data !== "saved") {
    return { error: "Nothing was changed. It had already been decided. Reload the page." };
  }
  return undefined;
}
