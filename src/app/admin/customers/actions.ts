"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { stripeClient } from "@/lib/stripe/client";
import { stripeSettings } from "@/lib/stripe/rules";
import { syncCompany } from "@/lib/stripe/sync";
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
  // Syncing a blocked company stops its renewal.
  const stopped = block ? await syncBilling(companyId) : true;
  revalidatePath("/admin", "layout");
  const done = block ? (stopped ? "blocked" : "blocked-billing") : "unblocked";
  redirect(`/admin/customers/${companyId}?done=${done}`, RedirectType.replace);
}

/** True when there is nothing in Stripe, or it was read and recorded. */
async function syncBilling(companyId: string) {
  const supabase = await createClient();
  const company = await supabase
    .from("companies")
    .select("stripe_customer_id")
    .eq("id", companyId)
    .maybeSingle();
  if (company.error) return false;
  const customerId = company.data?.stripe_customer_id;
  if (!customerId) return true;
  const settings = stripeSettings(process.env);
  if (!settings) return false;
  try {
    const request = { companyId, customerId };
    return (await syncCompany(stripeClient(settings), supabase, settings, request)) === "saved";
  } catch (error) {
    console.error("Billing sync failed", error);
    return false;
  }
}

export async function refreshBilling(input: unknown): Promise<{ error?: string; done?: boolean }> {
  await requireAdmin();
  const companyId = z.uuid().safeParse(input);
  if (!companyId.success) return { error: "Reload the page and try again." };
  if (!(await syncBilling(companyId.data))) {
    return { error: "Stripe couldn't be read. Nothing was changed. Try again in a minute." };
  }
  revalidatePath("/admin", "layout");
  return { done: true };
}
