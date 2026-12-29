import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sentLeadSchema } from "../../src/lib/customer-leads/sent-lead";
import { ownerSql, ownerUpdate, sqlText } from "../helpers/database";
import { leadVersion, qualifiedLead, send, subscribedCompany } from "../helpers/sent-lead";
import {
  anonClient,
  cleanUp,
  createAdmin,
  retirePermits,
  serviceClient,
  subscribe,
} from "../helpers/supabase";

const service = serviceClient();
const RUN = `REP-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let next = 0;

beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

const company = () => subscribedCompany(`${RUN} Co ${next++}`, users);
const lead = () => qualifiedLead(admin, `${RUN}-${next}`, `${RUN} Practice ${next++}`);

async function assign(leadId: string, companyId: string) {
  const { data } = await admin.client.rpc("assign_lead", {
    p_lead_id: leadId,
    p_company_id: companyId,
    p_version: await leadVersion(leadId),
  });
  expect(data).toBe("assigned");
}

async function items(companyId: string) {
  const { data, error } = await admin.client.rpc("report_items", { p_company_id: companyId });
  if (error) throw error;
  return data;
}

async function standing(companyId: string) {
  const { data, error } = await admin.client.rpc("report_companies", { p_company_id: companyId });
  if (error) throw error;
  return data[0];
}

const save = (companyId: string, version: number, intro: string) =>
  admin.client.rpc("save_report_intro", {
    p_company_id: companyId,
    p_version: version,
    p_intro: intro,
  });

describe("what a report holds", () => {
  it("is every assigned lead not yet sent, as it would be sent", async () => {
    const c = await company();
    const [sent, waiting] = [await lead(), await lead()];
    await send(admin, sent.id, c.id);
    await assign(waiting.id, c.id);

    const held = await items(c.id);
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ lead_id: waiting.id, problem: null });
    const copy = sentLeadSchema.parse(held[0].lead);
    expect(copy.businessName).toBe(waiting.name);
    expect(copy.contacts.length).toBeGreaterThan(0);
    expect(await standing(c.id)).toMatchObject({
      reports_sent: 1,
      delivered_leads: 1,
      ready_leads: 1,
      held_leads: 0,
      recipient_name: "Dana Owner",
      recipient_email: c.email,
    });
    // Looking changes nothing.
    const { data } = await service
      .from("lead_assignments")
      .select("delivered_at")
      .eq("lead_id", waiting.id)
      .single();
    expect(data!.delivered_at).toBeNull();
  });

  it("holds a lead back when the subscription lapses, and takes it again when paid", async () => {
    const c = await company();
    await assign((await lead()).id, c.id);
    await subscribe(c.id, { status: "canceled", paid_through: "2000-01-01T00:00:00Z" });
    expect((await items(c.id))[0].problem).toBe("no_subscription");
    expect(await standing(c.id)).toMatchObject({ access: "none", ready_leads: 0, held_leads: 1 });
    await subscribe(c.id);
    expect((await items(c.id))[0].problem).toBeNull();
  });

  it("holds a lead back when its county stops being live", async () => {
    const c = await company();
    const one = await lead();
    await assign(one.id, c.id);
    // Rolled back: the county list is shared by every test file.
    const problem = ownerSql(
      `begin;
       update public.counties set is_live = false where name = 'Loudoun';
       select private.lead_problem(${sqlText(one.id)});
       rollback;`,
    );
    expect(problem).toContain("county_not_live");
    expect((await items(c.id))[0].problem).toBeNull();
  });

  it("holds leads back once the period's reports are sent, except a top-up while short", async () => {
    const c = await company();
    const waiting = await lead();
    await assign(waiting.id, c.id);
    const earlier = new Date(Date.now() - 60_000);
    await send(admin, (await lead()).id, c.id, earlier);
    await send(admin, (await lead()).id, c.id);
    // Two reports, two leads: still short, so a top-up may go.
    expect(await standing(c.id)).toMatchObject({ reports_sent: 2, ready_leads: 1 });
    const third = new Date(Date.now() - 120_000);
    ownerUpdate(
      "lead_assignments",
      { delivered_at: third.toISOString() },
      { company_id: c.id, lead_id: waiting.id },
    );
    expect(await standing(c.id)).toMatchObject({ reports_sent: 3, ready_leads: 0 });
  });
});

describe("the introduction", () => {
  it("is saved, changed and removed, and never overwritten by an old page", async () => {
    const c = await company();
    const read = async () =>
      (await service.from("reports").select("intro, version").eq("company_id", c.id).single()).data;
    expect((await save(c.id, 0, "  Hello there.  ")).data).toBe("saved");
    expect(await read()).toEqual({ intro: "Hello there.", version: 1 });
    expect((await save(c.id, 0, "Old page")).data).toBe("stale");
    expect((await save(c.id, 1, "   ")).data).toBe("saved");
    expect(await read()).toEqual({ intro: null, version: 2 });
    expect((await save(c.id, 2, "x".repeat(1001))).error).not.toBeNull();
  });

  it("lets only one of two first saves win", async () => {
    const c = await company();
    const results = await Promise.all([save(c.id, 0, "One"), save(c.id, 0, "Two")]);
    expect(results.map((r) => r.data).sort()).toEqual(["saved", "stale"]);
  });
});

describe("customers and visitors", () => {
  it("can't see, prepare or write anything about reports", async () => {
    const c = await company();
    await assign((await lead()).id, c.id);
    await save(c.id, 0, "Private until sent");
    for (const client of [c.client, anonClient()]) {
      expect((await client.rpc("report_companies", {})).error).not.toBeNull();
      expect((await client.rpc("report_items", { p_company_id: c.id })).error).not.toBeNull();
      const written = await client.rpc("save_report_intro", {
        p_company_id: c.id,
        p_version: 1,
        p_intro: "Mine now",
      });
      expect(written.error).not.toBeNull();
      expect((await client.from("reports").select("*")).data ?? []).toEqual([]);
    }
    expect((await service.from("reports").insert({ company_id: c.id })).error).not.toBeNull();
  });
});
