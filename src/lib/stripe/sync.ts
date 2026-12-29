import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { FIRST_PERIOD_PRICE_CENTS, STANDARD_PRICE_CENTS } from "@/lib/billing/plan";
import { dayOf } from "@/lib/dates";
import { emailSettings, type EmailSettings } from "@/lib/resend/rules";
import type { Database } from "@/types/database";
import { notifyRefunds, type RefundNotice } from "./refund-email";
import type { StripeSettings } from "./rules";

/*
 * A notification is only a prompt. What gets recorded is what Stripe says now,
 * for the whole customer, so late, repeated or out-of-order news changes
 * nothing.
 */

export interface Flag {
  kind: "dispute" | "second_subscription";
  ref: string;
  detail: string;
}

export interface SyncRequest {
  companyId: string;
  customerId: string;
  event?: { id: string; type: string };
  flags?: Flag[];
  /** Refunds Stripe would not make at all. */
  refusals?: { refundRowId: string; attempt: number; reason: string }[];
  /** How customers are told of a refund. Taken from the environment when not given. */
  email?: EmailSettings | null;
}

export type SyncResult = "saved" | "gone" | "not_set_up";

const iso = (seconds: number | null | undefined) =>
  seconds ? new Date(seconds * 1000).toISOString() : null;

const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === "string" ? value : (value?.id ?? null);

/** Still running, or waiting for money. */
export const isLive = (subscription: Stripe.Subscription) =>
  !["canceled", "incomplete", "incomplete_expired"].includes(subscription.status);

function statusOf(status: Stripe.Subscription.Status) {
  if (status === "active" || status === "trialing") return "active";
  if (status === "past_due" || status === "unpaid" || status === "paused") return "past_due";
  return "canceled";
}

const subscriptionOf = (invoice: Stripe.Invoice) =>
  idOf(invoice.parent?.subscription_details?.subscription);

/** The dates the invoice pays for: the subscription's line, not the invoice's own. */
const periodOf = (invoice: Stripe.Invoice) =>
  invoice.lines.data.find((line) => line.parent?.subscription_item_details)?.period;

/** One of our refunds, as Stripe has it. */
interface RefundState {
  refundRowId: string;
  attempt: number;
  stripeRefundId: string;
  status: "pending" | "succeeded" | "failed";
  reason: string | null;
}

const gone = (refund: Stripe.Refund) => refund.status === "failed" || refund.status === "canceled";

const refundStatus = (refund: Stripe.Refund) =>
  gone(refund) ? "failed" : refund.status === "succeeded" ? "succeeded" : "pending";

/** A dispute that is still open, or was lost. One that was won no longer holds anything. */
async function isDisputed(stripe: Stripe, paymentIntentId: string) {
  const disputes = await stripe.disputes.list({ payment_intent: paymentIntentId, limit: 10 });
  return disputes.data.some((d) => d.status !== "won" && d.status !== "warning_closed");
}

/**
 * What was paid against an invoice, and what has happened to it since. A refund
 * that failed or was cancelled returned nothing.
 */
async function moneyOf(stripe: Stripe, invoiceId: string) {
  const payments = await stripe.invoicePayments.list({ invoice: invoiceId, status: "paid" });
  let paymentIntentId: string | null = null;
  let refundedCents = 0;
  let disputed = false;
  const refunds: RefundState[] = [];
  for (const payment of payments.data) {
    const intentId = idOf(payment.payment.payment_intent);
    if (!intentId) continue;
    paymentIntentId = intentId;
    const intent = await stripe.paymentIntents.retrieve(intentId, { expand: ["latest_charge"] });
    const charge = intent.latest_charge;
    if (charge && typeof charge !== "string" && charge.disputed) {
      disputed ||= await isDisputed(stripe, intentId);
    }
    const list = await stripe.refunds.list({ payment_intent: intentId, limit: 20 });
    for (const refund of list.data) {
      if (!gone(refund)) refundedCents += refund.amount;
      const rowId = refund.metadata?.guarantee_refund_id;
      if (rowId) {
        refunds.push({
          refundRowId: rowId,
          attempt: Number(refund.metadata?.attempt),
          stripeRefundId: refund.id,
          status: refundStatus(refund),
          reason: refund.failure_reason ?? null,
        });
      }
    }
  }
  return { paymentIntentId, refundedCents, disputed, refunds };
}

/**
 * An invoice still unpaid when its period ends is voided and the subscription
 * cancelled: no service is given for an unpaid period.
 */
async function endUnpaid(stripe: Stripe, invoices: Stripe.Invoice[], now: Date) {
  let changed = false;
  for (const invoice of invoices) {
    const period = periodOf(invoice);
    const subscriptionId = subscriptionOf(invoice);
    if (invoice.status !== "open" || !period || !invoice.id || !subscriptionId) continue;
    if (period.end * 1000 > now.getTime()) continue;
    await stripe.invoices.voidInvoice(invoice.id);
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    if (subscription.status !== "canceled") await stripe.subscriptions.cancel(subscriptionId);
    changed = true;
  }
  return changed;
}

async function read(stripe: Stripe, customer: string) {
  const [subscriptions, invoices] = await Promise.all([
    stripe.subscriptions.list({
      customer,
      status: "all",
      limit: 20,
      expand: ["data.default_payment_method"],
    }),
    stripe.invoices.list({ customer, limit: 24 }),
  ]);
  return { subscriptions: subscriptions.data, invoices: invoices.data };
}

export async function syncCompany(
  stripe: Stripe,
  database: SupabaseClient<Database>,
  settings: StripeSettings,
  request: SyncRequest,
  now = new Date(),
): Promise<SyncResult> {
  let { subscriptions, invoices } = await read(stripe, request.customerId);
  if (await endUnpaid(stripe, invoices, now)) {
    ({ subscriptions, invoices } = await read(stripe, request.customerId));
  }

  const live = subscriptions.filter(isLive);
  // The one in force, else the last that got as far as running.
  const current =
    live[0] ??
    subscriptions.find((s) => s.status !== "incomplete" && s.status !== "incomplete_expired");

  const flags: Flag[] = [...(request.flags ?? [])];
  for (const extra of live.slice(1)) {
    flags.push({
      kind: "second_subscription",
      ref: extra.id,
      detail: "This company has more than one subscription. Cancel the extra one in Stripe.",
    });
  }

  const periods = [];
  const refunds: RefundState[] = [];
  for (const invoice of invoices) {
    const period = periodOf(invoice);
    const subscriptionId = subscriptionOf(invoice);
    if (!period || !invoice.id || !subscriptionId) continue;
    const subscription = subscriptions.find((s) => s.id === subscriptionId);
    let status: "open" | "paid" | "void" =
      invoice.status === "paid"
        ? "paid"
        : invoice.status === "open" || invoice.status === "draft"
          ? "open"
          : "void";
    // Nothing more will be collected on an ended subscription's unfinished invoice.
    if (invoice.status === "draft" && (!subscription || !isLive(subscription))) status = "void";
    const discount = (invoice.total_discount_amounts ?? []).reduce((sum, d) => sum + d.amount, 0);
    const { refunds: ours, ...money } =
      status === "paid"
        ? await moneyOf(stripe, invoice.id)
        : { paymentIntentId: null, refundedCents: 0, disputed: false, refunds: [] };
    refunds.push(...ours);
    periods.push({
      invoiceId: invoice.id,
      subscriptionId,
      startsAt: iso(period.start),
      endsAt: iso(period.end),
      planCents:
        discount === STANDARD_PRICE_CENTS - FIRST_PERIOD_PRICE_CENTS
          ? FIRST_PERIOD_PRICE_CENTS
          : STANDARD_PRICE_CENTS,
      chargedCents: invoice.amount_paid,
      status,
      paidAt: iso(invoice.status_transitions.paid_at),
      ...money,
    });
  }

  const method = current?.default_payment_method;
  const card = method && typeof method !== "string" ? method.card : null;
  const periodEnd = current?.items.data[0]?.current_period_end;

  const { data, error } = await record(database, settings, {
    asOf: now.toISOString(),
    companyId: request.companyId,
    customerId: request.customerId,
    eventId: request.event?.id ?? null,
    eventType: request.event?.type ?? null,
    subscription: current
      ? {
          id: current.id,
          status: statusOf(current.status),
          anchorDate: dayOf(new Date(current.billing_cycle_anchor * 1000)),
          cancelAt: iso(current.cancel_at ?? (current.cancel_at_period_end ? periodEnd : null)),
          card: card
            ? { brand: card.brand, last4: card.last4, expMonth: card.exp_month, expYear: card.exp_year }
            : null,
        }
      : null,
    periods,
    flags,
    refunds,
    refusals: request.refusals ?? [],
  });
  if (error) throw new Error("Could not record billing", { cause: error });
  const saved = data as unknown as { result: string; blocked?: boolean; notify?: RefundNotice[] };
  if (saved.result === "gone") return "gone";
  if (saved.result !== "saved") return "not_set_up";

  const notified = await notifyRefunds(
    request.email === undefined ? emailSettings(process.env) : request.email,
    saved.notify ?? [],
  );
  if (notified.length) {
    const noted = await record(database, settings, {
      asOf: new Date().toISOString(),
      companyId: request.companyId,
      customerId: request.customerId,
      notified,
    });
    // The email went. The next read tries the note again, under the same key.
    if (noted.error) console.error("Could not note a refund email", noted.error);
  }

  // A blocked company isn't charged again, whatever was chosen in the portal.
  if (saved.blocked && (await stopRenewal(stripe, live))) {
    // Read and record again, so the stop shows without waiting to be notified.
    return syncCompany(stripe, database, settings, request);
  }
  return "saved";
}

/** A billing write, with the proof that it comes from this server. */
function record(database: SupabaseClient<Database>, settings: StripeSettings, body: object) {
  const payload = JSON.stringify(body);
  return database.rpc("record_billing", {
    p_payload: payload,
    p_proof: createHmac("sha256", settings.billingSecret).update(payload).digest("hex"),
  });
}

/** True when there was a renewal to stop. */
async function stopRenewal(stripe: Stripe, subscriptions: Stripe.Subscription[]) {
  let stopped = false;
  for (const subscription of subscriptions) {
    if (!isLive(subscription) || subscription.cancel_at_period_end || subscription.cancel_at) continue;
    await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: true });
    stopped = true;
  }
  return stopped;
}

/** The company a Stripe customer was made for. Only this server sets that. */
export async function companyOf(stripe: Stripe, customerId: string) {
  const customer = await stripe.customers.retrieve(customerId);
  return customer.deleted ? null : (customer.metadata.company_id ?? null);
}
