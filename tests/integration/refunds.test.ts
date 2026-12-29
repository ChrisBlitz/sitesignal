import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EmailSettings } from "../../src/lib/resend/rules";
import { stripeClient } from "../../src/lib/stripe/client";
import { handleEvent } from "../../src/lib/stripe/events";
import { sendRefund } from "../../src/lib/stripe/refunds";
import { syncCompany } from "../../src/lib/stripe/sync";
import { addPermit } from "../helpers/browser";
import { ownerSql, sqlText } from "../helpers/database";
import { BILLING_SECRET, fakeStripe, stripeSettingsFor } from "../helpers/fake-stripe";
import {
  anonClient,
  cleanUp,
  createAdmin,
  qualifyPermit,
  retirePermits,
  saveSettings,
  serviceClient,
  signUpConfirmed,
} from "../helpers/supabase";

const RUN = `RF-${Date.now()}`;
const users: string[] = [];
const service = serviceClient();
let fake: Awaited<ReturnType<typeof fakeStripe>>;
let admin: Awaited<ReturnType<typeof createAdmin>>;
const leads: string[] = [];
let next = 0;

/** A stand-in for the email service that keeps what it was sent. */
const mail: { to: string; key: string }[] = [];
let email: EmailSettings;
const inbox = createServer(async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  const body = JSON.parse(text) as { to: string };
  mail.push({ to: body.to, key: String(request.headers["idempotency-key"]) });
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ id: randomUUID() }));
});

beforeAll(async () => {
  fake = await fakeStripe();
  await new Promise<void>((done) => inbox.listen(0, "127.0.0.1", done));
  email = {
    apiKey: "re_test_stand_in",
    from: "SiteSignal <reports@test.example>",
    baseUrl: `http://127.0.0.1:${(inbox.address() as AddressInfo).port}`,
    proofSecret: "unused by refund email, but always present",
    unrestricted: true,
    allowList: [],
  };
  admin = await createAdmin();
  users.push(admin.userId);
  const stored = await service.rpc("set_billing_secret", { p_secret: BILLING_SECRET });
  if (stored.error) throw stored.error;
  for (let i = 0; i < 6; i++) {
    const permit = await addPermit(`${RUN}-${i}`, `${100 + i} Refund Way ${RUN}`, "Leesburg");
    leads.push(await qualifyPermit(admin.client, permit, `${RUN} Lead ${i}`));
  }
}, 60_000);

afterAll(async () => {
  await fake.close();
  inbox.close();
  await retirePermits(RUN);
  await cleanUp(users);
});

const settings = () => stripeSettingsFor(fake.url);
const at = (iso: string) => new Date(iso);
const days = (n: number, from = new Date()) => new Date(from.getTime() + n * 86_400_000);

async function company() {
  const account = await signUpConfirmed({ full_name: "Owner", company_name: `${RUN} ${next++}` });
  users.push(account.userId);
  const saved = await saveSettings(account.client);
  if (saved.error) throw saved.error;
  const { data } = await account.client.from("companies").select("id").single();
  return { ...account, id: data!.id };
}

async function period(
  companyId: string,
  from: Date,
  to: Date,
  over: { status?: string; charged_cents?: number; plan_cents?: number; refunded_cents?: number; disputed?: boolean } = {},
) {
  const { data, error } = await service
    .from("billing_periods")
    .insert({
      company_id: companyId,
      starts_at: from.toISOString(),
      ends_at: to.toISOString(),
      plan_cents: 15000,
      charged_cents: 15000,
      status: "paid",
      ...over,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

/** Leads sent to a company at a given time, written as the owner. Returns their ids. */
function deliver(companyId: string, count: number, when: Date) {
  const ids = Array.from({ length: count }, () => randomUUID());
  const rows = ids.map(
    (id, i) =>
      `(${sqlText(id)}, ${sqlText(leads[i])}, ${sqlText(companyId)}, ${sqlText(admin.userId)}, ${sqlText(when.toISOString())}, '{}')`,
  );
  ownerSql(`
    begin;
    alter table public.lead_assignments disable trigger user;
    insert into public.lead_assignments (id, lead_id, company_id, assigned_by, delivered_at, delivered)
    values ${rows.join(", ")};
    alter table public.lead_assignments enable trigger user;
    commit;
  `);
  return ids;
}

const invalidate = (leadId: string, when: Date | null) =>
  ownerSql(`
    begin;
    alter table public.leads disable trigger user;
    update public.leads set
      invalidated_at = ${when ? sqlText(when.toISOString()) : "null"},
      invalidated_by = ${when ? sqlText(admin.userId) : "null"},
      invalidated_reason = ${when ? "'Test'" : "''"}
     where id = ${sqlText(leadId)};
    alter table public.leads enable trigger user;
    commit;
  `);

const due = async (companyId: string) => {
  const { data, error } = await admin.client.rpc("refunds_due");
  if (error) throw error;
  return data.filter((row) => row.company_id === companyId);
};
const approve = async (periodId: string) =>
  (await admin.client.rpc("approve_refund", { p_period_id: periodId })).data as {
    result: string;
    id?: string;
  };
const record = async (companyId: string) =>
  (await service.from("guarantee_refunds").select("*").eq("company_id", companyId)).data!;

const FROM = at("2026-03-10T15:00:00Z");
const TO = at("2026-04-10T15:00:00Z");

describe("what is owed", () => {
  it("is a paid, ended period with fewer than six, at its plan price", async () => {
    const [five, six, first] = [await company(), await company(), await company()];
    for (const c of [five, six]) await period(c.id, FROM, TO);
    await period(first.id, FROM, TO, { plan_cents: 9900, charged_cents: 9900 });
    deliver(five.id, 5, days(1, FROM));
    deliver(six.id, 6, days(1, FROM));
    expect(await due(five.id)).toMatchObject([{ delivered: 5, amount_cents: 15000, hold: null }]);
    expect(await due(six.id)).toEqual([]);
    expect(await due(first.id)).toMatchObject([{ delivered: 0, amount_cents: 9900 }]);
  });

  it("counts both reports together and judges each period alone", async () => {
    const c = await company();
    await period(c.id, FROM, TO);
    await period(c.id, TO, days(30, TO));
    // Three in each report of the first period, none in the second.
    const ids = deliver(c.id, 6, days(1, FROM));
    ownerSql(`
      begin;
      alter table public.lead_assignments disable trigger user;
      update public.lead_assignments set delivered_at = ${sqlText(days(20, FROM).toISOString())}
       where id in (${ids.slice(3).map(sqlText).join(", ")});
      alter table public.lead_assignments enable trigger user;
      commit;
    `);
    expect(await due(c.id)).toMatchObject([{ starts_at: expect.stringContaining("2026-04-10") }]);
  });

  it("is nothing while the period runs, or when it was never paid", async () => {
    const [running, unpaid, voided] = [await company(), await company(), await company()];
    await period(running.id, days(-5), days(25));
    await period(unpaid.id, FROM, TO, { status: "open", charged_cents: 0 });
    await period(voided.id, FROM, TO, { status: "void", charged_cents: 0 });
    for (const c of [running, unpaid, voided]) expect(await due(c.id)).toEqual([]);
  });

  it("drops a confirmed dispute, and a lead found incorrect up to day 90", async () => {
    const c = await company();
    await period(c.id, FROM, TO);
    const ids = deliver(c.id, 6, days(1, FROM));
    expect(await due(c.id)).toEqual([]);

    invalidate(leads[0], days(91, TO));
    expect(await due(c.id)).toEqual([]);
    invalidate(leads[0], days(90, TO));
    expect(await due(c.id)).toMatchObject([{ delivered: 5 }]);
    invalidate(leads[0], null);

    ownerSql(`
      insert into public.lead_disputes (assignment_id, company_id, lead_id, reason, outcome, message,
        decided_by, decided_by_email, decided_at)
      values (${sqlText(ids[1])}, ${sqlText(c.id)}, ${sqlText(leads[1])}, 'Wrong', 'confirmed', 'Agreed',
        ${sqlText(admin.userId)}, 'a@test.example', now());
    `);
    expect(await due(c.id)).toMatchObject([{ delivered: 5 }]);
  });
});

describe("approving and closing", () => {
  it("is for an admin only, and happens once even when two click at once", async () => {
    const c = await company();
    const id = await period(c.id, FROM, TO);
    const refused = await c.client.rpc("approve_refund", { p_period_id: id });
    expect(refused.error?.code).toBe("42501");
    expect((await c.client.rpc("refunds_due")).error?.code).toBe("42501");
    const results = await Promise.all([approve(id), approve(id)]);
    expect(results.map((r) => r.result).sort()).toEqual(["not_due", "saved"]);
    expect(await record(c.id)).toMatchObject([{ status: "approved", amount_cents: 15000 }]);
    expect(await due(c.id)).toEqual([]);
  });

  it.each([
    ["disputed", { disputed: true }],
    ["partly_refunded", { refunded_cents: 5000 }],
    ["undercharged", { charged_cents: 10000 }],
  ])("holds a %s period, which only a written reason closes", async (hold, over) => {
    const c = await company();
    const id = await period(c.id, FROM, TO, over);
    expect(await due(c.id)).toMatchObject([{ hold }]);
    expect((await approve(id)).result).toBe("held");
    const blank = await admin.client.rpc("settle_refund", {
      p_period_id: id,
      p_note: " ",
      p_reference: "x",
    });
    expect(blank.error?.code).toBe("23514");
    const settled = await admin.client.rpc("settle_refund", {
      p_period_id: id,
      p_note: "Paid by bank",
      p_reference: "BANK-1",
    });
    expect(settled.data).toBe("saved");
    expect(await record(c.id)).toMatchObject([{ status: "settled", reference: "BANK-1" }]);
  });

  it("holds what is owed to a company that no longer exists", async () => {
    const gone = randomUUID();
    const id = await period(gone, FROM, TO);
    expect(await due(gone)).toMatchObject([{ hold: "company_gone" }]);
    expect((await approve(id)).result).toBe("held");
  });

  it("won't close by hand a refund that is simply due", async () => {
    const c = await company();
    const id = await period(c.id, FROM, TO);
    const settled = await admin.client.rpc("settle_refund", {
      p_period_id: id,
      p_note: "No",
      p_reference: "x",
    });
    expect(settled.data).toBe("stale");
    expect(await record(c.id)).toEqual([]);
  });
});

/** A company whose first, $99, period ended with no leads. */
async function short() {
  const c = await company();
  const stripe = stripeClient(settings());
  const customer = await stripe.customers.create({ metadata: { company_id: c.id } });
  const session = await stripe.checkout.sessions.create({
    customer: customer.id,
    mode: "subscription",
    discounts: [{ coupon: settings().couponId }],
    success_url: "http://localhost/billing",
  });
  const subscription = fake.complete(session.id, days(-40));
  // It renewed, so the first period is simply over.
  fake.renew(subscription.id, days(-9), true);
  const sync = () =>
    syncCompany(stripe, anonClient(), settings(), {
      companyId: c.id,
      customerId: customer.id,
      email,
    });
  await sync();
  const [row] = await due(c.id);
  const invoice = [...fake.invoices.values()]
    .filter((i) => i.customer === customer.id)
    .at(0)!;
  const approved = await approve(row.period_id);
  const send = () => sendRefund(stripe, admin.client, settings(), approved.id!, email);
  const made = () =>
    [...fake.refunds.values()].filter((r) => r.metadata.guarantee_refund_id === approved.id);
  const refunded = async () =>
    (await service.from("billing_periods").select("refunded_cents").eq("id", row.period_id).single())
      .data!.refunded_cents;
  const sentMail = () => mail.filter((m) => m.to === c.email);
  return {
    c,
    stripe,
    sync,
    send,
    made,
    refunded,
    sentMail,
    invoice,
    periodId: row.period_id,
    refundId: approved.id!,
    customer: customer.id,
    amount: row.amount_cents,
  };
}

describe("sending through Stripe", () => {
  it("returns the whole plan price once, and tells the customer once", async () => {
    const t = await short();
    expect(t.amount).toBe(9900);
    expect(await t.send()).toBe("sent");
    expect(await record(t.c.id)).toMatchObject([{ status: "succeeded", attempt: 1 }]);
    expect(await t.refunded()).toBe(9900);
    expect(await t.send()).toBe("sent");
    await t.sync();
    expect(t.made()).toMatchObject([{ amount: 9900 }]);
    expect(t.sentMail()).toEqual([{ to: t.c.email, key: `refund-${t.refundId}-1` }]);
    expect(await due(t.c.id)).toEqual([]);

    const mine = await t.c.client.rpc("my_refunds");
    expect(mine.data).toMatchObject([{ status: "succeeded", amount_cents: 9900, delivered: 0 }]);
    expect(Object.keys(mine.data![0])).not.toContain("approved_by_email");
    const other = await (await company()).client.rpc("my_refunds");
    expect(other.data).toEqual([]);
  });

  it("makes no second refund when the answer was lost and Stripe forgot the key", async () => {
    const t = await short();
    fake.setRefundMode("lose");
    expect(await t.send()).toBe("unknown");
    fake.setRefundMode("succeeded");
    expect(await record(t.c.id)).toMatchObject([{ status: "approved" }]);
    fake.forgetKeys();
    expect(await t.send()).toBe("sent");
    expect(t.made()).toHaveLength(1);
    expect(await record(t.c.id)).toMatchObject([{ status: "succeeded" }]);
  });

  it("follows a refund that fails later, and sends it again when asked", async () => {
    const t = await short();
    fake.setRefundMode("pending");
    expect(await t.send()).toBe("sent");
    fake.setRefundMode("succeeded");
    expect(await record(t.c.id)).toMatchObject([{ status: "pending" }]);
    expect(t.sentMail()).toEqual([]);

    const [refund] = t.made();
    refund.status = "failed";
    refund.failure_reason = "expired_or_canceled_card";
    await handleEvent(t.stripe, anonClient(), settings(), {
      id: `evt_refund_${t.c.id}`,
      type: "refund.failed",
      data: { object: refund },
    } as never);
    expect(await record(t.c.id)).toMatchObject([
      { status: "failed", failure_reason: "expired_or_canceled_card" },
    ]);
    expect(await t.refunded()).toBe(0);

    const retried = await admin.client.rpc("retry_refund", { p_refund_id: t.refundId });
    expect(retried.data).toBe("saved");
    expect(await t.send()).toBe("sent");
    // Old news about the first try changes nothing.
    await t.sync();
    expect(await record(t.c.id)).toMatchObject([{ status: "succeeded", attempt: 2 }]);
    expect(await t.refunded()).toBe(9900);
    expect(t.sentMail()).toHaveLength(1);

    const history = await service
      .from("guarantee_refund_events")
      .select("status")
      .eq("refund_id", t.refundId)
      .order("id");
    expect(history.data!.map((e) => e.status)).toEqual([
      "approved",
      "pending",
      "failed",
      "approved",
      "succeeded",
    ]);
  });

  it("records a refusal with Stripe's reason", async () => {
    const t = await short();
    fake.setRefundMode("refuse");
    expect(await t.send()).toBe("failed");
    fake.setRefundMode("succeeded");
    expect(await record(t.c.id)).toMatchObject([
      { status: "failed", failure_reason: "No such object" },
    ]);
    expect(t.made()).toEqual([]);
  });

  it("holds back when the payment is disputed after approval", async () => {
    const t = await short();
    fake.dispute(t.invoice.id);
    const held = await t.send();
    expect(held).toBe("held");
    expect(t.made()).toEqual([]);
  });

  it("takes a full refund made in Stripe as done, and holds a partial one", async () => {
    const [full, part] = [await short(), await short()];
    // Both were approved; a refund made by hand means the app must not add to it.
    fake.refund(full.invoice.id, 9900);
    fake.refund(part.invoice.id, 1000);
    expect(await full.send()).toBe("held");
    expect(await part.send()).toBe("held");
    expect([...full.made(), ...part.made()]).toEqual([]);
  });
});
