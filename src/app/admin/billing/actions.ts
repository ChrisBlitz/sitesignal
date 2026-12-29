"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { stripeClient } from "@/lib/stripe/client";
import { sendRefund, type RefundResult } from "@/lib/stripe/refunds";
import { stripeSettings } from "@/lib/stripe/rules";
import { createClient } from "@/lib/supabase/server";
import { settleSchema } from "@/lib/validation/refund";

type Problem = { error: string; fields?: Record<string, string> };

const RELOAD = { error: "Nothing was changed. Reload the page and try again." };
const NOT_SET_UP = { error: "Billing isn't set up on this server. Nothing was sent." };
const OUTCOMES: Partial<Record<RefundResult, string>> = {
  failed: "Stripe didn't make the refund. It's listed below with the reason.",
  held: "Not sent. The payment has changed since you approved it.",
  unknown: "Stripe didn't answer. It's still listed as approved, and sending again is safe.",
  gone: "Not sent. The company has no payment record any more.",
};

/** Sends an approved refund and says what happened, unless it went. */
async function deliver(refundId: string): Promise<Problem | undefined> {
  const settings = stripeSettings(process.env);
  if (!settings) return NOT_SET_UP;
  let result: RefundResult;
  try {
    result = await sendRefund(stripeClient(settings), await createClient(), settings, refundId);
  } catch (error) {
    console.error("Refund failed", refundId, error);
    result = "unknown";
  }
  revalidatePath("/admin", "layout");
  const problem = OUTCOMES[result];
  return problem ? { error: problem } : undefined;
}

export async function approveRefund(input: unknown): Promise<Problem | undefined> {
  await requireAdmin();
  const periodId = z.uuid().safeParse(input);
  if (!periodId.success) return RELOAD;
  // Nothing is approved on a server that couldn't send it.
  if (!stripeSettings(process.env)) return NOT_SET_UP;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("approve_refund", { p_period_id: periodId.data });
  if (error) return { error: "Nothing was changed. Try again in a minute." };
  const approved = data as { result: string; id?: string };
  if (approved.result !== "saved") {
    revalidatePath("/admin", "layout");
    return { error: "Nothing was changed. This refund is no longer due as shown. Reload the page." };
  }
  return deliver(approved.id!);
}

export async function sendApprovedRefund(input: unknown): Promise<Problem | undefined> {
  await requireAdmin();
  const refundId = z.uuid().safeParse(input);
  return refundId.success ? deliver(refundId.data) : RELOAD;
}

export async function retryRefund(input: unknown): Promise<Problem | undefined> {
  await requireAdmin();
  const refundId = z.uuid().safeParse(input);
  if (!refundId.success) return RELOAD;
  if (!stripeSettings(process.env)) return NOT_SET_UP;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("retry_refund", { p_refund_id: refundId.data });
  if (error) return { error: "Nothing was changed. Try again in a minute." };
  if (data !== "saved") return RELOAD;
  return deliver(refundId.data);
}

export async function settleRefund(
  input: unknown,
  values: unknown,
): Promise<Problem | undefined> {
  await requireAdmin();
  const periodId = z.uuid().safeParse(input);
  if (!periodId.success) return RELOAD;
  const parsed = settleSchema.safeParse(values);
  if (!parsed.success) {
    return {
      error: "Check the fields marked below.",
      fields: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])),
    };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("settle_refund", {
    p_period_id: periodId.data,
    p_note: parsed.data.note,
    p_reference: parsed.data.reference,
  });
  if (error) return { error: "Nothing was changed. Try again in a minute." };
  revalidatePath("/admin", "layout");
  return data === "saved" ? undefined : RELOAD;
}
