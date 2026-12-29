import type { SupabaseClient } from "@supabase/supabase-js";
import Stripe from "stripe";
import type { Database } from "@/types/database";
import type { StripeSettings } from "./rules";
import { syncCompany, type SyncRequest } from "./sync";

/**
 * sent: Stripe has it (pending or succeeded). failed: Stripe would not make it,
 * or it failed. held: the payment changed since approval. unknown: no answer, so
 * it stays approved and is safe to send again.
 */
export type RefundResult = "sent" | "failed" | "held" | "unknown" | "gone";

async function load(database: SupabaseClient<Database>, refundId: string) {
  const { data, error } = await database
    .from("guarantee_refunds")
    .select(
      "id, company_id, status, attempt, amount_cents, period:billing_periods(id, payment_intent_id, refunded_cents, disputed)",
    )
    .eq("id", refundId)
    .maybeSingle();
  if (error) throw new Error("Could not load the refund", { cause: error });
  return data;
}

/**
 * Sends one approved refund. What Stripe holds is read first and afterwards, so
 * sending again never makes a second one, even after it has forgotten the
 * idempotency key.
 */
export async function sendRefund(
  stripe: Stripe,
  database: SupabaseClient<Database>,
  settings: StripeSettings,
  refundId: string,
  email?: SyncRequest["email"],
): Promise<RefundResult> {
  let refund = await load(database, refundId);
  if (!refund) return "gone";
  const company = await database
    .from("companies")
    .select("stripe_customer_id")
    .eq("id", refund.company_id)
    .maybeSingle();
  if (company.error) throw new Error("Could not load the company", { cause: company.error });
  const customerId = company.data?.stripe_customer_id;
  if (!customerId) return "gone";

  const request: SyncRequest = { companyId: refund.company_id, customerId, email };
  const sync = async (more?: Partial<SyncRequest>) => {
    const saved = await syncCompany(stripe, database, settings, { ...request, ...more });
    if (saved !== "saved") throw new Error(`Billing was not recorded: ${saved}`);
    refund = await load(database, refundId);
  };

  await sync();
  if (refund?.status !== "approved") return refund?.status === "failed" ? "failed" : "sent";
  const { period, attempt, amount_cents: amount } = refund;
  if (period.disputed || period.refunded_cents > 0) return "held";

  const refuse = (reason: string) => sync({ refusals: [{ refundRowId: refundId, attempt, reason }] });
  if (!period.payment_intent_id) {
    await refuse("There is no card payment to refund.");
    return "failed";
  }
  try {
    await stripe.refunds.create(
      {
        payment_intent: period.payment_intent_id,
        amount,
        metadata: {
          guarantee_refund_id: refundId,
          billing_period_id: period.id,
          attempt: String(attempt),
        },
      },
      { idempotencyKey: `refund:${refundId}:${attempt}` },
    );
  } catch (error) {
    // Only a definite refusal is a failure. Anything else may have gone through.
    if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) {
      console.error("Refund not confirmed", refundId, error);
      return "unknown";
    }
    // The library puts Stripe's request number first; an admin only needs the reason.
    await refuse(error.message.replace(/^\[req_\w+\]\s*/, ""));
    return "failed";
  }
  await sync();
  // Stripe may still be working on it; the record moves when it says.
  return (refund?.status as string) === "failed" ? "failed" : "sent";
}
