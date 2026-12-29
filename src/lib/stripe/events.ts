import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import type { Database } from "@/types/database";
import type { StripeSettings } from "./rules";
import { companyOf, syncCompany, type Flag } from "./sync";

const HANDLED = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.created",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.payment_action_required",
  "invoice.voided",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.closed",
  "refund.created",
  "refund.updated",
  "refund.failed",
]);

const idOf = (value: unknown) =>
  typeof value === "string" ? value : ((value as { id?: string } | null)?.id ?? null);

/** Acts on one notification whose signature has been checked. */
export async function handleEvent(
  stripe: Stripe,
  database: SupabaseClient<Database>,
  settings: StripeSettings,
  event: Stripe.Event,
) {
  if (!HANDLED.has(event.type)) return "ignored";
  const object = event.data.object as {
    customer?: unknown;
    charge?: unknown;
    payment_intent?: unknown;
    id?: string;
  };
  let customerId = idOf(object.customer);
  const flags: Flag[] = [];
  // Disputes and refunds name the payment, not the customer.
  if (event.type.startsWith("charge.dispute.")) {
    const chargeId = idOf(object.charge);
    if (chargeId) customerId = idOf((await stripe.charges.retrieve(chargeId)).customer);
  }
  if (event.type.startsWith("refund.")) {
    const intentId = idOf(object.payment_intent);
    if (intentId) customerId = idOf((await stripe.paymentIntents.retrieve(intentId)).customer);
  }
  if (event.type === "charge.dispute.created") {
    flags.push({
      kind: "dispute",
      ref: object.id ?? event.id,
      detail: "A card payment was disputed. Nothing was changed.",
    });
  }
  if (!customerId) return "ignored";
  const companyId = await companyOf(stripe, customerId);
  if (!companyId) return "ignored";
  return syncCompany(stripe, database, settings, {
    companyId,
    customerId,
    event: { id: event.id, type: event.type },
    flags,
  });
}
