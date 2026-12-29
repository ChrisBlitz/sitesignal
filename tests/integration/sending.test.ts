import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prove, SENDING_SECRET, signed, WEBHOOK_SECRET } from "../helpers/fake-resend";
import { ownerSql, ownerUpdate, ownerWrite, sqlText } from "../helpers/database";
import { leadVersion, qualifiedLead, subscribedCompany } from "../helpers/sent-lead";
import {
  anonClient,
  cleanUp,
  createAdmin,
  retirePermits,
  serviceClient,
  subscribe,
} from "../helpers/supabase";

const service = serviceClient();
const RUN = `SEND-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let next = 0;

beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
  for (const set of [
    await service.rpc("set_sending_secret", { p_secret: SENDING_SECRET }),
    await service.rpc("set_email_webhook_secret", { p_secret: WEBHOOK_SECRET }),
  ]) {
    if (set.error) throw set.error;
  }
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

const company = () => subscribedCompany(`${RUN} Co ${next++}`, users);
const lead = () => qualifiedLead(admin, `${RUN}-${next}`, `${RUN} Practice ${next++}`);
type Company = Awaited<ReturnType<typeof company>>;

async function assign(leadId: string, companyId: string) {
  const { data } = await admin.client.rpc("assign_lead", {
    p_lead_id: leadId,
    p_company_id: companyId,
    p_version: await leadVersion(leadId),
  });
  expect(data).toBe("assigned");
}

/** A company with leads assigned and not yet sent. */
async function waiting(count = 1) {
  const c = await company();
  const leads = [];
  for (let i = 0; i < count; i += 1) {
    const one = await lead();
    await assign(one.id, c.id);
    leads.push(one);
  }
  return { c, leads };
}

async function draft(companyId: string) {
  const { data, error } = await admin.client.rpc("report_draft", { p_company_id: companyId });
  if (error) throw error;
  return data as { fingerprint: string; intro: string; items: { problem: string | null }[] };
}

async function begin(companyId: string, fingerprint?: string) {
  const { data, error } = await admin.client.rpc("begin_report_send", {
    p_company_id: companyId,
    p_fingerprint: fingerprint ?? (await draft(companyId)).fingerprint,
    p_subject: "Leads",
    p_html: "<p>Leads</p>",
    p_text: "Leads",
  });
  if (error) throw error;
  return data as { result: string; id?: string };
}

const claim = async (id: string) =>
  (
    (await admin.client.rpc("claim_send", { p_send_id: id, p_proof: prove(`claim.${id}`) })).data as {
      result: string;
    }
  ).result;
const accept = async (id: string, message = `message-${id}`) =>
  (
    await admin.client.rpc("record_send_accepted", {
      p_send_id: id,
      p_message_id: message,
      p_proof: prove(`accepted.${id}.${message}`),
    })
  ).data;
const fail = async (id: string, rejected: boolean) =>
  (
    await admin.client.rpc("record_send_failure", {
      p_send_id: id,
      p_error: "Test",
      p_rejected: rejected,
      p_proof: prove(`failed.${id}.${rejected}`),
    })
  ).data;
const resolve = async (
  id: string,
  sent: boolean,
  note = "It reached them",
  evidence = "Checked the dashboard",
) =>
  await admin.client.rpc("resolve_send", {
    p_send_id: id,
    p_sent: sent,
    p_note: note,
    p_evidence: evidence,
  });

/** The provider's signed notification about the email for a send. */
async function providerSays(id: string, type = "email.sent") {
  const payload = JSON.stringify({
    type,
    created_at: new Date().toISOString(),
    data: { email_id: `provider-${id}`, tags: { report_send: id } },
  });
  const headers = signed(payload);
  const { data } = await anonClient().rpc("receive_email_event", {
    p_event_id: headers["svix-id"],
    p_timestamp: headers["svix-timestamp"],
    p_signature: headers["svix-signature"],
    p_payload: payload,
  });
  expect(data).toBe("recorded");
}

const sendRow = async (id: string) =>
  (await service.from("report_sends").select("*").eq("id", id).single()).data!;
const assignments = async (companyId: string) =>
  (await service.from("lead_assignments").select("*").eq("company_id", companyId)).data!;
const delivered = async (c: Company) => (await c.client.rpc("my_leads")).data!;

/** Written down and attempted once, with no result yet recorded. */
async function started(count = 1) {
  const found = await waiting(count);
  const { result, id } = await begin(found.c.id);
  expect(result).toBe("started");
  expect(await claim(id!)).toBe("claimed");
  return { ...found, id: id! };
}

describe("a send the provider accepts", () => {
  it("delivers every lead at one instant from the database's clock", async () => {
    const { c, id } = await started(2);
    expect(await delivered(c)).toEqual([]);
    const before = ownerSql("select clock_timestamp()");
    expect(await accept(id)).toBe("sent");
    const after = ownerSql("select clock_timestamp()");

    const send = await sendRow(id);
    expect(send).toMatchObject({ status: "sent", number: 1, lead_count: 2 });
    const times = new Set((await assignments(c.id)).map((a) => a.delivered_at));
    expect([...times]).toEqual([send.sent_at]);
    expect(
      ownerSql(`select ${sqlText(send.sent_at!)}::timestamptz between ${sqlText(before)} and ${sqlText(after)}`),
    ).toBe("t");
    expect(await delivered(c)).toHaveLength(2);
  });

  it("gives the customer the copy that was emailed, even if the lead changed meanwhile", async () => {
    const { c, leads, id } = await started();
    ownerUpdate("leads", { reason: "Rewritten while sending" }, { id: leads[0].id });
    await accept(id);
    const [mine] = await delivered(c);
    expect((mine.lead as { reason: string }).reason).not.toBe("Rewritten while sending");
    const [item] = (await service.from("report_send_items").select("lead").eq("send_id", id)).data!;
    expect(mine.lead).toEqual(item.lead);
  });

  it("is recorded once, however often it is reported", async () => {
    const { id } = await started();
    await accept(id);
    const { sent_at } = await sendRow(id);
    expect(await accept(id, "another")).toBe("sent");
    expect(await sendRow(id)).toMatchObject({ sent_at, provider_message_id: `message-${id}` });
    expect(await claim(id)).toBe("gone");
    expect(await fail(id, true)).toBe("gone");
    expect(ownerWrite(`delete from public.report_sends where id = ${sqlText(id)}`).error).not.toBeNull();
    expect(
      ownerWrite(`update public.report_sends set sent_at = now() where id = ${sqlText(id)}`).error,
    ).not.toBeNull();
  });

  it("counts as a report, and clears the introduction it carried", async () => {
    const { c } = await waiting();
    await admin.client.rpc("save_report_intro", { p_company_id: c.id, p_version: 0, p_intro: "Hi" });
    const { id } = await begin(c.id);
    await claim(id!);
    await accept(id!);
    expect((await draft(c.id)).intro).toBe("");
    await assign((await lead()).id, c.id);
    const second = await begin(c.id);
    expect(await sendRow(second.id!)).toMatchObject({ number: 2 });
  });
});

describe("protection against a second send", () => {
  it("lets only one of two simultaneous sends start", async () => {
    const { c } = await waiting();
    const { fingerprint } = await draft(c.id);
    const results = await Promise.all([begin(c.id, fingerprint), begin(c.id, fingerprint)]);
    expect(results.map((r) => r.result).sort()).toEqual(["in_flight", "started"]);
  });

  it("lets only one attempt run at a time", async () => {
    const { c } = await waiting();
    const { id } = await begin(c.id);
    const results = await Promise.all([claim(id!), claim(id!)]);
    expect(results.sort()).toEqual(["busy", "claimed"]);
  });

  it("refuses to send anything the admin didn't see", async () => {
    const { c } = await waiting();
    const { fingerprint } = await draft(c.id);
    await assign((await lead()).id, c.id);
    expect((await begin(c.id, fingerprint)).result).toBe("changed");
    const again = (await draft(c.id)).fingerprint;
    await admin.client.rpc("save_report_intro", { p_company_id: c.id, p_version: 0, p_intro: "New" });
    expect((await begin(c.id, again)).result).toBe("changed");
  });

  it("refuses an empty report, and a company that isn't owed one", async () => {
    const c = await company();
    expect((await begin(c.id)).result).toBe("nothing");
    await subscribe(c.id, { status: "canceled", paid_through: "2000-01-01T00:00:00Z" });
    expect((await begin(c.id)).result).toBe("not_due");
  });

  it("won't retry after the provider has forgotten the key", async () => {
    const { id } = await started();
    await fail(id, false);
    ownerUpdate("report_sends", { first_attempt_at: "2000-01-01T00:00:00Z" }, { id });
    expect(await claim(id)).toBe("expired");
  });
});

describe("when it goes wrong", () => {
  it("frees the leads only when nothing can have left", async () => {
    const { c, id } = await started();
    expect(await fail(id, true)).toBe("failed");
    expect(await sendRow(id)).toMatchObject({ status: "failed", sent_at: null, last_error: "Test" });
    expect((await assignments(c.id))[0].delivered_at).toBeNull();
    const again = await begin(c.id);
    expect(again.result).toBe("started");
    expect(again.id).not.toBe(id);
  });

  it("keeps a doubtful send, even if a later attempt is refused", async () => {
    const { id } = await started();
    expect(await fail(id, false)).toBe("unconfirmed");
    expect(await claim(id)).toBe("claimed");
    expect(await fail(id, true)).toBe("unconfirmed");
    expect(await sendRow(id)).toMatchObject({ status: "sending", may_have_left: true });
    expect(await claim(id)).toBe("claimed");
    expect(await accept(id)).toBe("sent");
  });

  it("holds its leads so nothing can take them away or set them aside", async () => {
    const { c, leads, id } = await started();
    await fail(id, false);
    const [assignment] = await assignments(c.id);
    expect(
      (await admin.client.rpc("remove_assignment", { p_assignment_id: assignment.id })).data,
    ).toBe("sending");
    // Blocking still works; it just can't take back what may already have gone.
    const blocked = await admin.client.rpc("set_company_block", {
      p_company_id: c.id,
      p_blocked: true,
      p_reason: "Test",
    });
    expect(blocked.data).toBe("saved");
    expect(await assignments(c.id)).toHaveLength(1);
    expect((await draft(c.id)).items).toEqual([]);
    // A retry could be the first real send, so it is checked again.
    expect(await claim(id)).toBe("held");

    const aside = await admin.client.rpc("set_research_aside", {
      p_permit_id: leads[0].permitId,
      p_version: (await service.from("permits").select("updated_at").eq("id", leads[0].permitId).single())
        .data!.updated_at,
      p_status: "not_relevant",
      p_values: { reason: "Test" },
    });
    expect(aside.data).not.toBe("saved");

    // Settled as not sent, the usual rules apply again.
    expect((await resolve(id, false)).data).toBe("saved");
    expect(await assignments(c.id)).toEqual([]);
  });

  it("can't be marked sent on anyone's say-so", async () => {
    const { c, id } = await started();
    await fail(id, false);
    expect((await resolve(id, true)).data).toBe("no_evidence");
    // A failure reported by the provider isn't evidence it took the email.
    await providerSays(id, "email.failed");
    expect((await resolve(id, true)).data).toBe("no_evidence");
    expect((await sendRow(id)).status).toBe("sending");
    expect(await delivered(c)).toEqual([]);
  });

  it("is marked sent only on the provider's signed news, timed at the last attempt", async () => {
    const { c, id } = await started();
    // Not while an attempt is running.
    expect((await resolve(id, true)).data).toBe("busy");
    await fail(id, false);
    await providerSays(id);
    expect((await resolve(id, true, "  ")).error?.code).toBe("23514");
    expect((await resolve(id, true, "It arrived", " ")).error?.code).toBe("23514");
    expect((await resolve(id, false)).data).toBe("accepted");
    expect((await resolve(id, true)).data).toBe("saved");
    const send = await sendRow(id);
    expect(send).toMatchObject({
      status: "sent",
      sent_at: send.last_attempt_at,
      provider_message_id: `provider-${id}`,
      resolved_by_email: admin.email,
      resolution_note: "It reached them",
      resolution_evidence: "Checked the dashboard",
    });
    expect(send.resolution_event_id).not.toBeNull();
    expect(await delivered(c)).toHaveLength(1);
    expect((await resolve(id, false)).data).toBe("gone");
  });

  it("can't be recorded as accepted or refused without the app's proof", async () => {
    const { c, id } = await started();
    const forged = [
      admin.client.rpc("record_send_accepted", {
        p_send_id: id,
        p_message_id: "made-up",
        p_proof: "0".repeat(64),
      }),
      admin.client.rpc("record_send_failure", {
        p_send_id: id,
        p_error: "x",
        p_rejected: true,
        p_proof: prove(`failed.${id}.false`),
      }),
    ];
    for (const call of forged) expect((await call).error?.code).toBe("42501");
    const unproven = await admin.client.rpc("claim_send", { p_send_id: id, p_proof: "no" });
    expect(unproven.data).toEqual({ result: "not_set_up" });
    // A failure is recorded once, for the attempt that was running.
    expect(await fail(id, false)).toBe("unconfirmed");
    expect(await fail(id, true)).toBe("gone");
    expect(await delivered(c)).toEqual([]);
    expect((await sendRow(id)).status).toBe("sending");
  });
});

describe("who may send, and what the provider says", () => {
  it("is admins only", async () => {
    const { c, id } = await started();
    for (const client of [c.client, anonClient(), service]) {
      for (const call of [
        client.rpc("report_draft", { p_company_id: c.id }),
        client.rpc("claim_send", { p_send_id: id, p_proof: prove(`claim.${id}`) }),
        client.rpc("record_send_accepted", {
          p_send_id: id,
          p_message_id: "forged",
          p_proof: prove(`accepted.${id}.forged`),
        }),
        client.rpc("resolve_send", { p_send_id: id, p_sent: true, p_note: "x", p_evidence: "x" }),
      ]) {
        expect((await call).error).not.toBeNull();
      }
    }
    expect((await c.client.from("report_sends").select("*")).data).toEqual([]);
    expect((await sendRow(id)).status).toBe("sending");
  });

  it("is believed only with its signature over that exact body, once per event", async () => {
    const payload = JSON.stringify({
      type: "email.bounced",
      created_at: new Date().toISOString(),
      data: { email_id: `${RUN}-message`, bounce: { message: "Mailbox full" } },
    });
    const receive = async (headers: ReturnType<typeof signed>, body = payload) =>
      (
        await anonClient().rpc("receive_email_event", {
          p_event_id: headers["svix-id"],
          p_timestamp: headers["svix-timestamp"],
          p_signature: headers["svix-signature"],
          p_payload: body,
        })
      ).data;

    const forged = `whsec_${Buffer.from("some other secret entirely").toString("base64")}`;
    expect(await receive(signed(payload, `${RUN}-a`, forged))).toBe("bad_signature");
    expect(await receive(signed(payload, `${RUN}-b`), payload.replace("full", "gone"))).toBe(
      "bad_signature",
    );
    const old = signed(payload, `${RUN}-c`, WEBHOOK_SECRET, Date.now() - 3_600_000);
    expect(await receive(old)).toBe("bad_signature");

    const good = signed(payload, `${RUN}-d`);
    expect([await receive(good), await receive(good)]).toEqual(["recorded", "recorded"]);
    const { data } = await service
      .from("email_events")
      .select("*")
      .eq("message_id", `${RUN}-message`);
    expect(data).toMatchObject([{ kind: "bounced", detail: "Mailbox full" }]);
    for (const client of [anonClient(), admin.client]) {
      const attempt = await client.rpc("set_email_webhook_secret", { p_secret: forged });
      expect(attempt.error).not.toBeNull();
    }
  });
});
