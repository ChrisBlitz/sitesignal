import "server-only";
import { createClient } from "@/lib/supabase/server";
import { stripeClient } from "./client";
import type { StripeSettings } from "./rules";
import { isLive, syncCompany } from "./sync";

export type Destination = { url: string } | { error: string };

const NOTHING = "Nothing was charged.";

interface Buyer {
  companyId: string;
  companyName: string;
  email: string;
  blocked: boolean;
}

/** Whether a company may subscribe: finished setup, in a county we cover, not blocked. */
export async function cannotSubscribe(companyId: string, blocked: boolean) {
  if (blocked) return "Your account is on hold. Contact us.";
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("company_counties")
    .select("county:counties(is_live)")
    .eq("company_id", companyId);
  if (error) throw new Error("Could not load your company", { cause: error });
  return data.some((row) => row.county?.is_live)
    ? null
    : "We don't cover your county yet, so you can't subscribe. You're on the waiting list.";
}

/** The signed-in company's Stripe customer, or null before the first checkout. */
async function customerIdOf(companyId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("companies")
    .select("stripe_customer_id")
    .eq("id", companyId)
    .single();
  if (error) throw new Error("Could not load your company", { cause: error });
  return data.stripe_customer_id;
}

/** Brings the record up to date with Stripe, for the signed-in company. */
export async function refreshOwnBilling(companyId: string, settings: StripeSettings) {
  const customerId = await customerIdOf(companyId);
  if (!customerId) return;
  await syncCompany(stripeClient(settings), await createClient(), settings, {
    companyId,
    customerId,
  });
}

/** A Stripe Checkout page for this company, or why there can't be one. */
export async function startCheckout(
  buyer: Buyer,
  settings: StripeSettings,
  appUrl: string,
): Promise<Destination> {
  const refusal = await cannotSubscribe(buyer.companyId, buyer.blocked);
  if (refusal) return { error: `${NOTHING} ${refusal}` };

  const stripe = stripeClient(settings);
  const supabase = await createClient();
  let customerId = await customerIdOf(buyer.companyId);
  // The same key for the same company, so two clicks make one customer.
  customerId ??= (
    await stripe.customers.create(
      { name: buyer.companyName, email: buyer.email, metadata: { company_id: buyer.companyId } },
      { idempotencyKey: `customer:${buyer.companyId}` },
    )
  ).id;
  // Records the customer against the company, and whatever Stripe already holds.
  const synced = await syncCompany(stripe, supabase, settings, {
    companyId: buyer.companyId,
    customerId,
  });
  if (synced !== "saved") return { error: `${NOTHING} Billing isn't set up on this server.` };

  const subscriptions = await stripe.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 20,
  });
  if (subscriptions.data.some(isLive)) {
    return { error: `${NOTHING} You already have a subscription.` };
  }

  const sessions = await stripe.checkout.sessions.list({ customer: customerId, limit: 100 });
  const open = sessions.data.find((s) => s.status === "open" && s.url);
  if (open?.url) return { url: open.url };

  // $99 is for a company that has never paid for a period.
  const paid = await supabase
    .from("billing_periods")
    .select("id", { count: "exact", head: true })
    .eq("company_id", buyer.companyId)
    .eq("status", "paid");
  if (paid.error) return { error: `${NOTHING} Try again in a minute.` };
  const introductory = paid.count === 0;

  const session = await stripe.checkout.sessions.create(
    {
      mode: "subscription",
      customer: customerId,
      line_items: [{ price: settings.priceId, quantity: 1 }],
      ...(introductory ? { discounts: [{ coupon: settings.couponId }] } : {}),
      success_url: `${appUrl}/billing?checkout=done`,
      cancel_url: `${appUrl}/billing`,
    },
    // Two clicks at once get the same page.
    { idempotencyKey: `checkout:${buyer.companyId}:${sessions.data.length}` },
  );
  return session.url ? { url: session.url } : { error: `${NOTHING} Try again in a minute.` };
}

/** Stripe's own page for changing the card, seeing invoices and cancelling. */
export async function openPortal(
  companyId: string,
  settings: StripeSettings,
  appUrl: string,
): Promise<Destination> {
  const customerId = await customerIdOf(companyId);
  if (!customerId) return { error: "You don't have a subscription yet." };
  const session = await stripeClient(settings).billingPortal.sessions.create({
    customer: customerId,
    configuration: settings.portalId,
    return_url: `${appUrl}/billing?checkout=done`,
  });
  return { url: session.url };
}
