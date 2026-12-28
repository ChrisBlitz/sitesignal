"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { blockReasonSchema } from "@/lib/validation/company";

const target = z.object({ companyId: z.uuid(), block: z.boolean() });

/** Returned only when nothing was done; success reloads the page. */
export async function setBlock(
  where: unknown,
  values: unknown,
): Promise<{ error: string; fields?: Record<string, string> }> {
  await requireAdmin();
  const parsedTarget = target.safeParse(where);
  if (!parsedTarget.success) return { error: "Nothing was changed. Reload the page and try again." };
  const parsed = blockReasonSchema.safeParse(values);
  if (!parsed.success) {
    return { error: "Check the fields marked below.", fields: { reason: parsed.error.issues[0].message } };
  }

  const { companyId, block } = parsedTarget.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_company_block", {
    p_company_id: companyId,
    p_blocked: block,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: "Nothing was changed. Try again in a minute." };
  if (data !== "saved") {
    return { error: "Nothing was changed. Reload the page to see the status this company has now." };
  }
  revalidatePath("/admin", "layout");
  redirect(`/admin/customers/${companyId}?done=${block ? "blocked" : "unblocked"}`, RedirectType.replace);
}
