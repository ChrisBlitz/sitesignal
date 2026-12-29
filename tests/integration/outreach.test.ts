import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canDispute } from "../../src/lib/billing/disputes";
import { ownerSql, ownerWrite, sqlText } from "../helpers/database";
import { qualifiedLead, send, subscribedCompany } from "../helpers/sent-lead";
import { anonClient, cleanUp, createAdmin, retirePermits, serviceClient } from "../helpers/supabase";

const service = serviceClient();
const RUN = `OUT-${Date.now()}`;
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
type Company = Awaited<ReturnType<typeof company>>;

/** One lead sent to each of the companies named. */
async function sentTo(companies: Company[], at?: Date) {
  const one = await lead();
  const ids = [];
  for (const c of companies) ids.push(await send(admin, one.id, c.id, at));
  return { lead: one, ids };
}

async function mine(c: Company, id: string) {
  const { data, error } = await c.client.rpc("my_leads").eq("id", id).single();
  if (error) throw error;
  return data;
}

const setStatus = async (c: Company, id: string, from: string, to: string) =>
  (await c.client.rpc("set_lead_status", { p_id: id, p_from: from, p_to: to })).data;
const note = async (c: Company, id: string, body: string) =>
  c.client.rpc("add_lead_note", { p_id: id, p_body: body });
const dispute = async (c: Company, id: string, reason = "The business never moved in.") =>
  (await c.client.rpc("open_dispute", { p_id: id, p_reason: reason })).data;
const disputeId = async (assignmentId: string) =>
  (await service.from("lead_disputes").select("id").eq("assignment_id", assignmentId).single())
    .data!.id;
const decide = (id: string, outcome: string, message = "We checked with the business.") =>
  admin.client.rpc("decide_dispute", { p_dispute_id: id, p_outcome: outcome, p_message: message });

const progress = (companyId: string) =>
  Number(
    ownerSql(`select delivered_leads from private.period_progress(${sqlText(companyId)}, now())`),
  );

describe("two companies sharing a lead", () => {
  it("never see or change each other's status, notes or disputes", async () => {
    const [a, b] = [await company(), await company()];
    const { ids } = await sentTo([a, b]);
    expect(await setStatus(a, ids[0], "not_contacted", "interested")).toMatchObject({
      result: "saved",
    });
    expect((await note(a, ids[0], "Alpha's private note")).data).toBe("saved");
    expect(await dispute(a, ids[0], "Alpha's private reason")).toBe("opened");

    const theirs = await mine(b, ids[1]);
    expect(theirs).toMatchObject({ status: "not_contacted", dispute_outcome: null });
    expect((await b.client.from("lead_notes").select("*")).data).toEqual([]);
    expect((await b.client.from("lead_status_events").select("*")).data).toEqual([]);
    expect((await b.client.from("lead_disputes").select("*")).data).toEqual([]);

    // Nor by naming the other company's assignment.
    expect(await setStatus(b, ids[0], "interested", "lost")).toEqual({ result: "not_found" });
    expect((await note(b, ids[0], "Planted")).data).toBe("not_found");
    expect(await dispute(b, ids[0])).toBe("not_found");
    expect((await mine(a, ids[0])).status).toBe("interested");
  });
});

describe("status", () => {
  it("keeps every change, and an undo is one more", async () => {
    const a = await company();
    const { ids } = await sentTo([a]);
    await setStatus(a, ids[0], "not_contacted", "contacted");
    await setStatus(a, ids[0], "contacted", "won");
    await setStatus(a, ids[0], "won", "contacted");
    // Saving what is already there adds nothing.
    await setStatus(a, ids[0], "contacted", "contacted");
    const { data } = await a.client.from("lead_status_events").select("status").order("id");
    expect(data!.map((e) => e.status)).toEqual(["contacted", "won", "contacted"]);
  });

  it("refuses a save that didn't see the newest one", async () => {
    const a = await company();
    const { ids } = await sentTo([a]);
    await setStatus(a, ids[0], "not_contacted", "interested");
    expect(await setStatus(a, ids[0], "not_contacted", "lost")).toEqual({
      result: "stale",
      current: "interested",
    });
    expect((await mine(a, ids[0])).status).toBe("interested");
  });

  it("lets only one of two simultaneous saves win", async () => {
    const a = await company();
    const { ids } = await sentTo([a]);
    const results = await Promise.all(
      ["won", "lost"].map((to) => setStatus(a, ids[0], "not_contacted", to)),
    );
    expect(results.map((r) => (r as { result: string }).result).toSorted()).toEqual([
      "saved",
      "stale",
    ]);
  });

  it("refuses an unknown status, an unsent lead and a blank or long note", async () => {
    const a = await company();
    const { ids } = await sentTo([a]);
    const bad = await a.client.rpc("set_lead_status", {
      p_id: ids[0],
      p_from: "not_contacted",
      p_to: "maybe",
    });
    expect(bad.error?.code).toBe("23514");
    expect((await note(a, ids[0], " \n ")).error?.code).toBe("23514");
    expect((await note(a, ids[0], "x".repeat(2001))).error?.code).toBe("23514");

    const unsent = await lead();
    await admin.client.rpc("assign_lead", {
      p_lead_id: unsent.id,
      p_company_id: a.id,
      p_version: (await service.from("leads").select("updated_at").eq("id", unsent.id).single())
        .data!.updated_at,
    });
    const waiting = await service
      .from("lead_assignments")
      .select("id")
      .eq("lead_id", unsent.id)
      .single();
    expect(await setStatus(a, waiting.data!.id, "not_contacted", "won")).toEqual({
      result: "not_found",
    });
    expect(await dispute(a, waiting.data!.id)).toBe("not_found");
  });

  it("works while the company is blocked", async () => {
    const a = await company();
    const { ids } = await sentTo([a]);
    await admin.client.rpc("set_company_block", {
      p_company_id: a.id,
      p_blocked: true,
      p_reason: "Test",
    });
    expect(await setStatus(a, ids[0], "not_contacted", "contacted")).toMatchObject({
      result: "saved",
    });
    expect((await note(a, ids[0], "Still working it")).data).toBe("saved");
    expect(await dispute(a, ids[0])).toBe("opened");
  });
});

describe("notes", () => {
  it("can't be read by an admin, and can't be changed by anyone", async () => {
    const a = await company();
    const { ids } = await sentTo([a]);
    await note(a, ids[0], "Ask for the manager on Tuesday");
    expect((await admin.client.from("lead_notes").select("*")).data).toEqual([]);
    expect((await a.client.from("lead_notes").delete().eq("assignment_id", ids[0])).error?.code).toBe(
      "42501",
    );
    expect(
      ownerWrite(`update public.lead_notes set body = 'x' where assignment_id = ${sqlText(ids[0])}`)
        .error,
    ).not.toBeNull();
  });
});

describe("disputes", () => {
  it("are accepted through day 14 and refused on day 15", async () => {
    const a = await company();
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
    for (const [age, expected] of [
      [0, "opened"],
      [14, "opened"],
      [15, "closed"],
    ] as const) {
      const at = daysAgo(age);
      const { ids } = await sentTo([a], at);
      expect([age, await dispute(a, ids[0])]).toEqual([age, expected]);
      expect(canDispute(at, new Date())).toBe(expected === "opened");
    }
  });

  it("agrees with the billing rule at the edges, across the clocks changing", () => {
    const delivered = "2026-03-01T04:30:00Z";
    for (const now of [
      "2026-03-01T04:29:00Z",
      "2026-03-15T03:59:00Z",
      "2026-03-15T04:00:00Z",
      "2026-03-14T12:00:00Z",
    ]) {
      const inDatabase = ownerSql(
        `select private.dispute_window_open(${sqlText(delivered)}, ${sqlText(now)})`,
      );
      expect([now, inDatabase === "t"]).toEqual([now, canDispute(new Date(delivered), new Date(now))]);
    }
  });

  it("can be raised once, and not for a lead already incorrect", async () => {
    const a = await company();
    const first = await sentTo([a]);
    expect(await dispute(a, first.ids[0])).toBe("opened");
    expect(await dispute(a, first.ids[0])).toBe("exists");

    const second = await sentTo([a]);
    await admin.client.rpc("mark_lead_incorrect", {
      p_lead_id: second.lead.id,
      p_version: (await service.from("leads").select("updated_at").eq("id", second.lead.id).single())
        .data!.updated_at,
      p_reason: "Wrong",
    });
    expect(await dispute(a, second.ids[0])).toBe("incorrect");
  });

  it.each(["confirmed", "rejected"])("once %s, counts for that company alone", async (outcome) => {
    const [a, b] = [await company(), await company()];
    const { ids, lead: one } = await sentTo([a, b]);
    await dispute(a, ids[0]);
    const id = await disputeId(ids[0]);
    expect([progress(a.id), progress(b.id)]).toEqual([1, 1]);

    expect((await decide(id, outcome, "Our finding")).data).toBe("saved");
    expect([progress(a.id), progress(b.id)]).toEqual([outcome === "confirmed" ? 0 : 1, 1]);
    const row = await mine(a, ids[0]);
    expect(row).toMatchObject({ dispute_outcome: outcome, dispute_message: "Our finding" });
    expect(JSON.stringify(row)).not.toContain(admin.userId);
    expect(JSON.stringify(row)).not.toContain(admin.email);
    expect((await mine(b, ids[1])).dispute_outcome).toBeNull();
    // The lead itself is untouched.
    const stored = await service.from("leads").select("invalidated_at").eq("id", one.id).single();
    expect(stored.data!.invalidated_at).toBeNull();

    // Decided once: not again, and not past the function.
    expect((await decide(id, outcome === "confirmed" ? "rejected" : "confirmed")).data).toBe("stale");
    expect(
      ownerWrite(`update public.lead_disputes set message = 'x' where id = ${sqlText(id)}`).error,
    ).not.toBeNull();
    expect(
      ownerWrite(`delete from public.lead_disputes where id = ${sqlText(id)}`).error,
    ).not.toBeNull();
  });

  it("can only be decided by an admin, with a message", async () => {
    const a = await company();
    const { ids } = await sentTo([a]);
    expect(await dispute(a, ids[0])).toBe("opened");
    const id = await disputeId(ids[0]);
    for (const client of [a.client, anonClient()]) {
      const { error } = await client.rpc("decide_dispute", {
        p_dispute_id: id,
        p_outcome: "confirmed",
        p_message: "Mine",
      });
      expect(error?.code).toBe("42501");
    }
    expect((await decide(id, "confirmed", "  ")).error?.code).toBe("23514");
    expect((await decide(id, "maybe")).error?.code).toBe("23514");
    expect((await mine(a, ids[0])).dispute_outcome).toBe("open");
  });

  it("can't be forged by visitors or the server key", async () => {
    const a = await company();
    const { ids } = await sentTo([a]);
    const visitor = await anonClient().rpc("open_dispute", { p_id: ids[0], p_reason: "x" });
    expect(visitor.error?.code).toBe("42501");
    const direct = await service
      .from("lead_status_events")
      .insert({ assignment_id: ids[0], company_id: a.id, status: "won" });
    expect(direct.error?.code).toBe("42501");
  });
});
