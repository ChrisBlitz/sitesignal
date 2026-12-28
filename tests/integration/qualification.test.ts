import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isValidContactValue } from "../../src/lib/validation/contact";
import type { Json } from "../../src/types/database";
import {
  anonClient,
  cleanUp,
  completeDraft,
  createAdmin,
  loudounAuthority,
  qualifyPermit,
  retirePermits,
  serviceClient,
  signUpConfirmed,
} from "../helpers/supabase";
import { ownerDelete, ownerUpdate } from "../helpers/database";

// Qualification, Early Watch, Not relevant and marking a lead incorrect.
const service = serviceClient();
const RUN = `QUA-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let customer: Awaited<ReturnType<typeof signUpConfirmed>>;
let authority: { id: string; county_id: string };
let next = 0;

beforeAll(async () => {
  authority = await loudounAuthority();
  admin = await createAdmin();
  customer = await signUpConfirmed({ full_name: "Quinn", company_name: `${RUN} Cleaning` });
  users.push(admin.userId, customer.userId);
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

/** Each permit gets its own street unless one is given. */
async function addPermit(address?: string, extra: object = {}) {
  const n = next++;
  const { data, error } = await service
    .from("permits")
    .insert({
      permit_number: `${RUN}-${n}`,
      issuing_authority_id: authority.id,
      address: address ?? `${n} ${RUN} Road`,
      city: "Testville",
      county_id: authority.county_id,
      project_type: "tenant_improvement",
      issue_date: "2026-01-05",
      description: "Exam rooms and reception.",
      source_url: "https://records.test.example/1",
      ...extra,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

const named = () => `Practice ${RUN} ${next++}`;

async function leadOf(permitId: string) {
  const { data, error } = await service
    .from("lead_permits")
    .select("lead:leads!lead_permits_lead_id_fkey(*)")
    .eq("permit_id", permitId)
    .maybeSingle();
  if (error) throw error;
  return data?.lead ?? null;
}

const statusOf = async (id: string) =>
  (await service.from("permits").select("research_status").eq("id", id).single()).data!
    .research_status;

const eventsOf = async (permitId: string) =>
  (await service.from("lead_events").select("*").contains("permit_ids", [permitId]).order("id"))
    .data!;

async function save(permitId: string, values: Record<string, Json>) {
  const version = (await leadOf(permitId))?.updated_at ?? null;
  const { data, error } = await admin.client.rpc("save_research", {
    p_permit_id: permitId,
    p_version: version as never,
    p_values: values,
  });
  if (error) throw error;
  return data as { status: string; leadId: string };
}

async function qualify(permitId: string, client = admin.client) {
  const lead = (await leadOf(permitId))!;
  const { data, error } = await client.rpc("qualify_lead", {
    p_lead_id: lead.id,
    p_version: lead.updated_at,
  });
  return { result: data as { status: string; missing?: string[]; leadId?: string }, error };
}

/** What a decision is checked against: the lead's version, or the permit's when there's no lead. */
const versionOf = async (permitId: string) =>
  (await leadOf(permitId))?.updated_at ??
  (await service.from("permits").select("updated_at").eq("id", permitId).single()).data!.updated_at;

async function aside(permitId: string, status: string, values: Record<string, string>) {
  return admin.client.rpc("set_research_aside", {
    p_permit_id: permitId,
    p_version: await versionOf(permitId),
    p_status: status,
    p_values: values,
  });
}

async function reopen(permitId: string, reason = "") {
  return admin.client.rpc("reopen_research", {
    p_permit_id: permitId,
    p_version: await versionOf(permitId),
    p_reason: reason,
  });
}

async function incorrect(permitId: string, reason: string) {
  const lead = (await leadOf(permitId))!;
  return admin.client.rpc("mark_lead_incorrect", {
    p_lead_id: lead.id,
    p_version: lead.updated_at,
    p_reason: reason,
  });
}

async function correct(permitId: string, values: Record<string, string>) {
  const row = await service.from("permits").select("updated_at").eq("id", permitId).single();
  const { data, error } = await admin.client.rpc("correct_permit", {
    p_id: permitId,
    p_version: row.data!.updated_at,
    p_reason: "The county record was wrong.",
    p_values: values,
  });
  if (error) throw error;
  return data;
}

const phone = (value: string, state = "verified") => ({
  phone: { value, state, confirmation: "now" },
  email: { value: "", state: "not_researched", confirmation: "now" },
});
const email = (value: string) => ({
  phone: { value: "", state: "not_researched", confirmation: "now" },
  email: { value, state: "verified", confirmation: "now" },
});

describe("qualifying", () => {
  it("records who and when, moves the permit and keeps a history entry", async () => {
    const id = await addPermit();
    await save(id, completeDraft(named()));
    expect((await qualify(id)).result).toEqual({ status: "qualified" });

    const lead = (await leadOf(id))!;
    expect(lead.qualified_by).toBe(admin.userId);
    expect(Date.parse(lead.qualified_at!)).not.toBeNaN();
    expect(await statusOf(id)).toBe("qualified");
    expect(await eventsOf(id)).toMatchObject([
      { kind: "qualified", actor_id: admin.userId, actor_email: admin.email },
    ]);
  });

  it.each<[string, Record<string, Json>]>([
    ["business", { businessName: "" , addressConfirmation: "none", evidenceConfirmation: "none",
      contacts: phone("703-555-0112", "not_researched") }],
    ["businessType", { businessType: "" }],
    ["address", { addressConfirmation: "none" }],
    ["opportunity", { evidenceConfirmation: "none" }],
    ["contact", { contacts: phone("703-555-0112", "failed") }],
    ["askFor", { askForTitle: "  " }],
  ])("is refused without %s", async (key, over) => {
    const id = await addPermit();
    await save(id, { ...completeDraft(named()), ...over });
    const { result } = await qualify(id);
    expect(result.status).toBe("incomplete");
    expect(result.missing).toContain(key);
    expect(await statusOf(id)).toBe("in_research");
  });

  // The permit supplies the other three, and the permit table won't hold them blank.
  it.each<[string, object]>([
    ["address", { address: " " }],
    ["projectType", { project_type: null }],
    ["issueDate", { issue_date: null }],
    ["permitNumber", { permit_number: " " }],
  ])("can't even be given a permit without %s", async (_key, blank) => {
    const { error } = await service
      .from("permits")
      .update(blank as never)
      .eq("id", await addPermit());
    expect(["23502", "23514"]).toContain(error?.code);
  });

  it.each([
    ["a phone number", phone("(703) 555-0199 ext. 4")],
    ["an email address", email("front.desk@practice.test.example")],
  ])("passes with only %s, no person's name and no optional details", async (_label, contacts) => {
    const id = await addPermit();
    await save(id, { ...completeDraft(named()), contacts, reason: "Cleaning needed.", details: {} });
    expect((await qualify(id)).result.status).toBe("qualified");
  });

  it("refuses a stale version and a second time", async () => {
    const id = await addPermit();
    await save(id, completeDraft(named()));
    const lead = (await leadOf(id))!;
    await save(id, { ...completeDraft(lead.business_name), askForTitle: "Office manager" });
    const stale = await admin.client.rpc("qualify_lead", {
      p_lead_id: lead.id,
      p_version: lead.updated_at,
    });
    expect(stale.data).toEqual({ status: "stale" });
    expect((await qualify(id)).result.status).toBe("qualified");
    expect((await qualify(id)).result.status).toBe("locked");
  });

  it("qualifies once when asked twice at the same moment", async () => {
    const id = await addPermit();
    await save(id, completeDraft(named()));
    const results = await Promise.all([qualify(id), qualify(id)]);
    expect(results.map((r) => r.result.status).sort()).toEqual(["qualified", "stale"]);
    expect(await eventsOf(id)).toHaveLength(1);
  });

  it("counts grouped permits as one lead", async () => {
    const [first, second] = [await addPermit("1 Grouped Way A"), await addPermit("2 Grouped Way B")];
    const { leadId } = await save(first, completeDraft(named()));
    const version = (await leadOf(first))!.updated_at;
    await admin.client.rpc("attach_permit", {
      p_lead_id: leadId,
      p_version: version,
      p_permit_id: second,
    });
    expect((await qualify(first)).result.status).toBe("qualified");
    expect([await statusOf(first), await statusOf(second)]).toEqual(["qualified", "qualified"]);
    const events = await eventsOf(second);
    expect(events).toHaveLength(1);
    expect(events[0].permit_ids).toHaveLength(2);
  });

  it("refuses the newer of two leads a correction brought together", async () => {
    const name = named();
    const older = await addPermit(`${next} ${RUN} Older Rd`);
    const newer = await addPermit(`${next} ${RUN} Newer Rd`);
    await save(older, completeDraft(name));
    await save(newer, completeDraft(name));
    const olderAddress = (await service.from("permits").select("address").eq("id", older).single())
      .data!.address;
    await correct(newer, { address: olderAddress });
    await save(newer, completeDraft(name));

    const olderLead = (await leadOf(older))!;
    expect((await qualify(newer)).result).toEqual({ status: "duplicate", leadId: olderLead.id });
    expect((await qualify(older)).result.status).toBe("qualified");
  });
});

describe("what can't be written, even with the service key", () => {
  const force = (id: string) =>
    service.from("permits").update({ research_status: "qualified" }).eq("id", id);

  it("refuses a qualified permit with no lead, on update or insert", async () => {
    expect((await force(await addPermit())).error?.code).toBe("23514");
    const planted = addPermit(undefined, { research_status: "qualified" });
    await expect(planted).rejects.toMatchObject({ code: "23514" });
  });

  it("refuses a status or a qualification on its own", async () => {
    const id = await addPermit();
    await save(id, completeDraft(named()));
    expect((await force(id)).error?.code).toBe("23514");
    const half = ownerUpdate(
      "leads",
      { qualified_at: new Date().toISOString(), qualified_by: admin.userId },
      { id: (await leadOf(id))!.id },
    );
    expect(half.error?.code).toBe("23514");
    expect(await statusOf(id)).toBe("in_research");
  });

  it("refuses taking a requirement away from a qualified lead", async () => {
    const id = await addPermit();
    const leadId = await qualifyPermit(admin.client, id);
    const attempts = [
      ownerUpdate("leads", { ask_for_title: "" }, { id: leadId }),
      ownerUpdate("leads", { business_name: "Someone Else" }, { id: leadId }),
      ownerDelete("lead_contacts", { lead_id: leadId }),
      ownerDelete("leads", { id: leadId }),
      await service.from("permits").update({ research_status: "in_research" }).eq("id", id),
    ];
    for (const attempt of attempts) expect(attempt.error).not.toBeNull();
    expect((await leadOf(id))!.ask_for_title).toBe("Practice manager");
    expect(await statusOf(id)).toBe("qualified");
  });

  it("keeps a qualified lead locked against saving and regrouping", async () => {
    const id = await addPermit();
    await qualifyPermit(admin.client, id);
    const lead = (await leadOf(id))!;
    expect((await save(id, completeDraft(lead.business_name))).status).toBe("locked");
  });

  it("can't rewrite or erase the history", async () => {
    const id = await addPermit();
    await qualifyPermit(admin.client, id);
    const before = await eventsOf(id);
    for (const client of [service, admin.client]) {
      const changed = await client.from("lead_events").update({ reason: "x" }).eq("id", before[0].id);
      const erased = await client.from("lead_events").delete().eq("id", before[0].id);
      expect([changed.error?.code, erased.error?.code]).toEqual(["42501", "42501"]);
    }
    expect(await eventsOf(id)).toEqual(before);
  });
});

describe("Early Watch and Not relevant", () => {
  const waiting = { waitingReason: "Tenant not named", estimatedOpening: "Spring", recheckOn: "2099-03-01" };
  const row = async (id: string) =>
    (await service.from("early_watch").select("*").eq("permit_id", id).maybeSingle()).data;

  it("holds a permit that has no lead, and lets it back", async () => {
    const id = await addPermit();
    expect((await aside(id, "early_watch", waiting)).data).toBe("saved");
    expect(await statusOf(id)).toBe("early_watch");
    expect(await row(id)).toMatchObject({
      waiting_reason: "Tenant not named",
      estimated_opening: "Spring",
      recheck_on: "2099-03-01",
    });
    expect((await save(id, completeDraft(named()))).status).toBe("locked");

    expect((await reopen(id)).data).toBe("saved");
    expect(await statusOf(id)).toBe("in_research");
    expect(await row(id)).toBeNull();
    expect((await eventsOf(id)).map((e) => e.kind)).toEqual(["early_watch", "reopened"]);
  });

  it("can be updated, then marked not relevant", async () => {
    const id = await addPermit();
    await save(id, completeDraft(named()));
    await aside(id, "early_watch", waiting);
    await aside(id, "early_watch", { ...waiting, recheckOn: "2099-04-01" });
    expect((await row(id))!.recheck_on).toBe("2099-04-01");
    expect((await aside(id, "not_relevant", { reason: "Residential" })).data).toBe("saved");
    expect(await statusOf(id)).toBe("not_relevant");
    expect(await row(id)).toBeNull();
    expect((await eventsOf(id)).at(-1)).toMatchObject({ kind: "not_relevant", reason: "Residential" });
  });

  it("needs a reason, and a date that isn't past", async () => {
    const id = await addPermit();
    const refused = [
      await aside(id, "early_watch", { ...waiting, waitingReason: " " }),
      await aside(id, "early_watch", { ...waiting, recheckOn: "2020-01-01" }),
      await aside(id, "early_watch", { waitingReason: "x" }),
      await aside(id, "not_relevant", {}),
      await aside(id, "qualified", { reason: "x" }),
    ];
    expect(refused.map((r) => r.error?.code)).toEqual(["23514", "23514", "23514", "23514", "23514"]);
    expect(await statusOf(id)).toBe("new");
  });

  it("still blocks a second lead for the same business and location", async () => {
    const name = named();
    const address = `${next++} ${RUN} Held Rd`;
    const first = await addPermit(address);
    await save(first, completeDraft(name));
    await aside(first, "not_relevant", { reason: "Out of scope" });
    const second = await addPermit(address);
    expect((await save(second, completeDraft(name))).status).toBe("duplicate");
  });

  it("takes in a later permit for the same business, at the same status", async () => {
    const id = await addPermit();
    await qualifyPermit(admin.client, id);
    const before = (await leadOf(id))!;
    const address = (await service.from("permits").select("address").eq("id", id).single()).data!;
    const later = await addPermit(address.address);
    const grouped = await admin.client.rpc("attach_permit", {
      p_lead_id: before.id,
      p_version: before.updated_at,
      p_permit_id: later,
      p_confirmed_status: "qualified",
    });
    expect(grouped.data).toBe("saved");
    expect(await statusOf(later)).toBe("qualified");
    expect((await leadOf(id))!.main_permit_id).toBe(id);

    const version = (await leadOf(id))!.updated_at;
    for (const fn of ["detach_permit", "set_main_permit"] as const) {
      const { data } = await admin.client.rpc(fn, {
        p_lead_id: before.id,
        p_version: version,
        p_permit_id: later,
      });
      expect(data).toBe("locked");
    }
  });
});

describe("reopening and marking incorrect", () => {
  it("needs a reason to reopen a qualified lead, which must qualify again", async () => {
    const id = await addPermit();
    await qualifyPermit(admin.client, id);
    expect((await reopen(id)).error?.code).toBe("23514");
    expect((await reopen(id, "Wrong contact")).data).toBe("saved");
    expect((await leadOf(id))!.qualified_at).toBeNull();
    expect(await statusOf(id)).toBe("in_research");
    expect((await qualify(id)).result.status).toBe("qualified");
  });

  it("marks incorrect with a reason, once, keeping what was there", async () => {
    const id = await addPermit();
    await qualifyPermit(admin.client, id);
    expect((await incorrect(id, " ")).error?.code).toBe("23514");
    expect((await incorrect(id, "The business never moved in")).data).toBe("saved");
    const lead = (await leadOf(id))!;
    expect(lead).toMatchObject({
      invalidated_by: admin.userId,
      invalidated_reason: "The business never moved in",
    });
    expect(lead.qualified_at).not.toBeNull();
    expect(await statusOf(id)).toBe("qualified");
    expect((await incorrect(id, "Again")).data).toBe("stale");

    expect((await reopen(id, "It did move in")).data).toBe("saved");
    expect((await leadOf(id))!).toMatchObject({ invalidated_at: null, invalidated_reason: "" });
    expect((await eventsOf(id)).map((e) => e.kind)).toEqual([
      "qualified",
      "marked_incorrect",
      "reopened",
    ]);
  });

  it("can't mark a draft incorrect", async () => {
    const id = await addPermit();
    await save(id, completeDraft(named()));
    expect((await incorrect(id, "x")).data).toBe("stale");
  });
});

describe("correcting a qualified lead's permit", () => {
  it("returns it to research when a requirement no longer holds", async () => {
    const id = await addPermit();
    await qualifyPermit(admin.client, id);
    await correct(id, { address: `${next++} ${RUN} Moved Rd` });
    expect(await statusOf(id)).toBe("in_research");
    expect((await leadOf(id))!.qualified_at).toBeNull();
    expect((await eventsOf(id)).at(-1)).toMatchObject({
      kind: "returned_by_correction",
      reason: "The county record was wrong.",
      actor_id: admin.userId,
    });
  });

  it("leaves it qualified when all nine still hold", async () => {
    const id = await addPermit();
    await qualifyPermit(admin.client, id);
    await correct(id, { issue_date: "2026-02-01", applicant: "A builder" });
    expect(await statusOf(id)).toBe("qualified");
  });

  it("leaves a lead marked incorrect as it is", async () => {
    const id = await addPermit();
    await qualifyPermit(admin.client, id);
    await incorrect(id, "Wrong business");
    await correct(id, { address: `${next++} ${RUN} Elsewhere Rd` });
    expect(await statusOf(id)).toBe("qualified");
    expect((await leadOf(id))!.invalidated_at).not.toBeNull();
  });

  it("can't bring two qualified leads to one location", async () => {
    const name = named();
    const [a, b] = [await addPermit(), await addPermit()];
    await save(a, completeDraft(name));
    await save(b, completeDraft(name));
    await qualify(a);
    await qualify(b);

    const address = (await service.from("permits").select("address").eq("id", a).single()).data!
      .address;
    await correct(b, { address });
    expect(await statusOf(b)).toBe("in_research");
    await save(b, completeDraft(name));
    expect((await qualify(b)).result).toEqual({ status: "duplicate", leadId: (await leadOf(a))!.id });
  });
});

// The screen's checklist and the database must agree about what a working contact is.
describe("contact rules match the checklist", () => {
  it.each<["phone" | "email", string]>([
    ["phone", "7035550100"],
    ["phone", "+1 (703) 555-0100"],
    ["phone", "703.555.0100 x42"],
    ["phone", "703-555-0100, extension 7"],
    ["phone", "555-0100"],
    ["phone", "27035550100"],
    ["phone", "703-555-0100 front desk"],
    ["phone", "call 703-555-0100"],
    ["email", "office@practice.example"],
    ["email", "first.last+desk@sub.practice.co"],
    ["email", "o'neill@practice.example"],
    ["email", ".office@practice.example"],
    ["email", "of..fice@practice.example"],
    ["email", "office.@practice.example"],
    ["email", "office@practice"],
    ["email", "office@practice.c"],
    ["email", "office@prac_tice.example"],
  ])("%s %s", async (type, value) => {
    const id = await addPermit();
    await save(id, { ...completeDraft(named()), contacts: phone("", "not_researched") });
    const lead = (await leadOf(id))!;
    const saved = await admin.client.rpc("save_research", {
      p_permit_id: id,
      p_version: lead.updated_at,
      p_values: {
        ...completeDraft(lead.business_name),
        contacts: type === "phone" ? phone(value) : email(value),
      },
    });
    // A value the database won't even record as verified is refused outright.
    const accepted = saved.error ? false : (await qualify(id)).result.status === "qualified";
    expect(accepted).toBe(isValidContactValue(type, value));
  });
});

describe("who may decide", () => {
  it("refuses customers and visitors every action and both new tables", async () => {
    const id = await addPermit();
    await save(id, completeDraft(named()));
    const lead = (await leadOf(id))!;
    for (const client of [customer.client, anonClient()]) {
      const attempts = [
        await client.rpc("qualify_lead", { p_lead_id: lead.id, p_version: lead.updated_at }),
        await client.rpc("set_research_aside", {
          p_permit_id: id,
          p_version: lead.updated_at,
          p_status: "not_relevant",
          p_values: { reason: "x" },
        }),
        await client.rpc("reopen_research", {
          p_permit_id: id,
          p_version: lead.updated_at,
          p_reason: "x",
        }),
        await client.rpc("mark_lead_incorrect", {
          p_lead_id: lead.id,
          p_version: lead.updated_at,
          p_reason: "x",
        }),
      ];
      expect(attempts.map((a) => a.error?.code)).toEqual(Array(4).fill("42501"));
      for (const table of ["early_watch", "lead_events"] as const) {
        const read = await client.from(table).select("*");
        expect(read.data ?? []).toEqual([]);
      }
    }
    expect(await statusOf(id)).toBe("in_research");
  });

  it("refuses an admin's token once its session has ended", async () => {
    const leaver = await createAdmin();
    users.push(leaver.userId);
    const id = await addPermit();
    await save(id, completeDraft(named()));
    const lead = (await leadOf(id))!;
    await leaver.client.auth.signOut();

    const response = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/qualify_lead`,
      {
        method: "POST",
        headers: {
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
          Authorization: `Bearer ${leaver.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ p_lead_id: lead.id, p_version: lead.updated_at }),
      },
    );
    expect(response.ok).toBe(false);
    expect(await statusOf(id)).toBe("in_research");
  });

  it("refuses the service key, which is nobody", async () => {
    const id = await addPermit();
    await save(id, completeDraft(named()));
    expect((await qualify(id, service as never)).error?.code).toBe("42501");
  });
});
