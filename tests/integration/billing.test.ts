import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stripeClient } from "../../src/lib/stripe/client";
import { handleEvent } from "../../src/lib/stripe/events";
import { stripeSettings } from "../../src/lib/stripe/rules";
import { syncCompany } from "../../src/lib/stripe/sync";
import { ownerSql, sqlText } from "../helpers/database";
import { BILLING_SECRET, fakeStripe, stripeSettingsFor } from "../helpers/fake-stripe";
import {
  anonClient,
  cleanUp,
  createAdmin,
  saveSettings,
  serviceClient,
  signUpConfirmed,
} from "../helpers/supabase";

const RUN = `BL-${Date.now()}`;
const users: string[] = [];
const service = serviceClient();
let fake: Awaited<ReturnType<typeof fakeStripe>>;
let admin: Awaited<ReturnType<typeof createAdmin>>;
let next = 0;

beforeAll(async () => {
  fake = await fakeStripe();
  admin = await createAdmin();
  users.push(admin.userId);
  const stored = await service.rpc("set_billing_secret", { p_secret: BILLING_SECRET });
  if (stored.error) throw stored.error;
});

afterAll(async () => {
  await fake.close();
  await cleanUp(users);
});

async function company() {
  const account = await signUpConfirmed({ full_name: "Owner", company_name: `${RUN} ${next++}` });
  users.push(account.userId);
  const saved = await saveSettings(account.client);
  if (saved.error) throw saved.error;
  const { data } = await account.client.from("companies").select("id").single();
  return { ...account, id: data!.id };
}

const access = (companyId: string, at = new Date()) =>
  ownerSql(
    `select private.subscription_access(${sqlText(companyId)}, ${sqlText(at.toISOString())})`,
  );

const days = (n: number, from = new Date()) => new Date(from.getTime() + n * 86_400_000);

async function period(
  companyId: string,
  from: Date,
  to: Date,
  status: "open" | "paid" | "void",
  subscription = "sub_a",
) {
  const { error } = await service.from("billing_periods").insert({
    company_id: companyId,
    stripe_subscription_id: subscription,
    starts_at: from.toISOString(),
    ends_at: to.toISOString(),
    plan_cents: 15000,
    charged_cents: status === "paid" ? 15000 : 0,
    status,
  });
  if (error) throw error;
}

describe("access comes from what was billed", () => {
  it("is active exactly from the start of a paid period to its end", async () => {
    const c = await company();
    const [from, to] = [new Date("2026-03-31T23:30:00Z"), new Date("2026-04-30T23:30:00Z")];
    await period(c.id, from, to, "paid");
    expect(access(c.id, new Date(from.getTime() - 1000))).toBe("none");
    expect(access(c.id, from)).toBe("active");
    expect(access(c.id, new Date(to.getTime() - 1000))).toBe("active");
    expect(access(c.id, to)).toBe("none");
  });

  it("gives seven New York days on an unpaid renewal, then pauses", async () => {
    const c = await company();
    // The renewal fails on Mar 4 in New York; clocks change on Mar 8.
    const renewal = new Date("2026-03-05T04:30:00Z");
    await period(c.id, days(-28, renewal), renewal, "paid");
    await period(c.id, renewal, days(31, renewal), "open");
    expect(access(c.id, new Date("2026-03-12T03:59:00Z"))).toBe("grace");
    expect(access(c.id, new Date("2026-03-12T04:00:00Z"))).toBe("paused");
  });

  it("gives nothing for a first payment that never went through, or a voided one", async () => {
    const [first, voided] = [await company(), await company()];
    await period(first.id, days(-1), days(29), "open");
    expect(access(first.id)).toBe("none");
    await period(voided.id, days(-60), days(-30), "paid");
    await period(voided.id, days(-1), days(29), "void");
    expect(access(voided.id)).toBe("none");
  });

  it("doesn't count another subscription's payment toward grace", async () => {
    const c = await company();
    await period(c.id, days(-60), days(-30), "paid", "sub_old");
    await period(c.id, days(-1), days(29), "open", "sub_new");
    expect(access(c.id)).toBe("none");
  });
});

describe("recording what Stripe says", () => {
  const settings = () => stripeSettingsFor(fake.url);

  /** A company that has paid on the checkout page. */
  async function subscribed(at = new Date()) {
    const c = await company();
    const stripe = stripeClient(settings());
    const customer = await stripe.customers.create({ metadata: { company_id: c.id } });
    const session = await stripe.checkout.sessions.create({
      customer: customer.id,
      mode: "subscription",
      discounts: [{ coupon: settings().couponId }],
      success_url: "http://localhost/billing",
    });
    const subscription = fake.complete(session.id, at);
    const sync = () =>
      syncCompany(stripe, anonClient(), settings(), { companyId: c.id, customerId: customer.id });
    return { c, stripe, customer: customer.id, subscription: subscription.id as string, sync };
  }

  const periods = async (companyId: string) =>
    (
      await service
        .from("billing_periods")
        .select("status, plan_cents, charged_cents, refunded_cents, stripe_invoice_id")
        .eq("company_id", companyId)
        .order("starts_at")
    ).data!;

  it("records the first month at $99 and gives access", async () => {
    const { c, sync, customer } = await subscribed();
    expect(await sync()).toBe("saved");
    expect(await periods(c.id)).toMatchObject([
      { status: "paid", plan_cents: 9900, charged_cents: 9900, refunded_cents: 0 },
    ]);
    expect(access(c.id)).toBe("active");
    const saved = await service
      .from("companies")
      .select("stripe_customer_id")
      .eq("id", c.id)
      .single();
    expect(saved.data!.stripe_customer_id).toBe(customer);
    const subscription = await service
      .from("company_subscriptions")
      .select("status, card_last4, cancel_at")
      .eq("company_id", c.id)
      .single();
    expect(subscription.data).toEqual({ status: "active", card_last4: "4242", cancel_at: null });
  });

  it("changes nothing when told twice, or when old news arrives late", async () => {
    const { c, sync, stripe, customer, subscription } = await subscribed(days(-40));
    fake.renew(subscription, days(-9), true);
    await sync();
    const before = await periods(c.id);
    expect(before.map((p) => p.charged_cents)).toEqual([9900, 15000]);
    const event = {
      id: `evt_${c.id}`,
      type: "invoice.created",
      data: { object: { customer } },
    } as never;
    await handleEvent(stripe, anonClient(), settings(), event);
    await handleEvent(stripe, anonClient(), settings(), event);
    expect(await periods(c.id)).toEqual(before);
    const events = await service.from("stripe_events").select("type").eq("event_id", `evt_${c.id}`);
    expect(events.data).toHaveLength(1);
  });

  it("follows a failed renewal through grace to payment", async () => {
    const { c, sync, subscription } = await subscribed(days(-33));
    const invoice = fake.renew(subscription, days(-2), false);
    await sync();
    expect(access(c.id)).toBe("grace");
    fake.pay(invoice.id);
    await sync();
    expect(access(c.id)).toBe("active");
    expect((await periods(c.id)).map((p) => p.status)).toEqual(["paid", "paid"]);
  });

  it("voids an invoice unpaid at the period's end and cancels", async () => {
    const { c, sync, subscription } = await subscribed(days(-70));
    const invoice = fake.renew(subscription, days(-35), false);
    await sync();
    expect(fake.invoices.get(invoice.id)!.status).toBe("void");
    expect(fake.subscriptions.get(subscription)!.status).toBe("canceled");
    expect((await periods(c.id)).map((p) => p.status)).toEqual(["paid", "void"]);
    expect(access(c.id)).toBe("none");
  });

  it("records a refund made in Stripe, and keeps the most it has seen", async () => {
    const { c, sync } = await subscribed();
    await sync();
    const [first] = await periods(c.id);
    fake.refund(first.stripe_invoice_id!, 9900);
    await sync();
    expect((await periods(c.id))[0].refunded_cents).toBe(9900);
  });

  it("stops renewal for a blocked company", async () => {
    const { c, sync, subscription } = await subscribed();
    await admin.client.rpc("set_company_block", {
      p_company_id: c.id,
      p_blocked: true,
      p_reason: "Test",
    });
    await sync();
    expect(fake.subscriptions.get(subscription)!.cancel_at_period_end).toBe(true);
    const recorded = await service
      .from("company_subscriptions")
      .select("cancel_at")
      .eq("company_id", c.id)
      .single();
    expect(recorded.data!.cancel_at).not.toBeNull();
  });

  it("flags a second subscription and a disputed payment without acting", async () => {
    const { c, sync, stripe, customer } = await subscribed();
    const session = await stripe.checkout.sessions.create({
      customer,
      mode: "subscription",
      success_url: "http://localhost/billing",
    });
    fake.complete(session.id);
    await sync();
    const first = [...fake.invoices.values()].find((i) => i.customer === customer)!;
    await handleEvent(stripe, anonClient(), settings(), {
      id: `evt_dispute_${c.id}`,
      type: "charge.dispute.created",
      data: { object: { id: `dp_${c.id}`, charge: first.charge_for_test } },
    } as never);
    const flags = await service.from("billing_flags").select("kind").eq("company_id", c.id);
    expect(flags.data!.map((f) => f.kind).sort()).toEqual(["dispute", "second_subscription"]);
    expect([...fake.subscriptions.values()].filter((s) => s.customer === customer)).toSatisfy(
      (rows: { status: string }[]) => rows.every((row) => row.status === "active"),
    );
  });
});

describe("who may write billing records", () => {
  const call = async (companyId: string, secret: string, asOf = new Date()) => {
    const payload = JSON.stringify({
      asOf: asOf.toISOString(),
      companyId,
      customerId: `cus_forged_${companyId}`,
      periods: [],
    });
    return anonClient().rpc("record_billing", {
      p_payload: payload,
      p_proof: createHmac("sha256", secret).update(payload).digest("hex"),
    });
  };

  it("is only the app: no proof, a wrong one or an old one writes nothing", async () => {
    const c = await company();
    for (const attempt of [
      await call(c.id, "a different secret of thirty-two or more"),
      await call(c.id, BILLING_SECRET, days(-1)),
    ]) {
      expect(attempt.data).toEqual({ result: "bad_proof" });
    }
    const direct = await c.client
      .from("billing_periods")
      .insert({ company_id: c.id, starts_at: days(-1).toISOString(), ends_at: days(30).toISOString(), plan_cents: 9900, status: "paid" });
    expect(direct.error?.code).toBe("42501");
    expect((await c.client.rpc("set_billing_secret", { p_secret: "x".repeat(40) })).error?.code).toBe(
      "42501",
    );
    expect(access(c.id)).toBe("none");
  });

  it("can't move a company to another Stripe customer", async () => {
    const c = await company();
    expect((await call(c.id, BILLING_SECRET)).data).toMatchObject({ result: "saved" });
    await service.from("companies").update({ stripe_customer_id: `cus_real_${c.id}` }).eq("id", c.id);
    expect((await call(c.id, BILLING_SECRET)).error?.code).toBe("23514");
  });

  it("takes no live key and no unknown address", () => {
    const env = {
      STRIPE_SECRET_KEY: "sk_test_x",
      STRIPE_WEBHOOK_SECRET: "whsec_x",
      STRIPE_PRICE_ID: "price_x",
      STRIPE_COUPON_ID: "c",
      STRIPE_PORTAL_ID: "bpc_x",
      BILLING_SECRET: "x".repeat(32),
    };
    expect(stripeSettings(env)).not.toBeNull();
    expect(stripeSettings({ ...env, STRIPE_SECRET_KEY: "sk_live_x" })).toBeNull();
    expect(stripeSettings({ ...env, STRIPE_API_BASE: "https://example.com" })).toBeNull();
    expect(stripeSettings({ ...env, BILLING_SECRET: "short" })).toBeNull();
  });
});
