import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadContactQueue, loadContacts, type Group } from "@/lib/contacts/load";
import { loadPermitIdentity } from "@/lib/identity/load";
import { ownerDelete, ownerUpdate } from "../helpers/database";
import { leadVersion, qualifiedLead, sendReport, subscribedCompany } from "../helpers/sent-lead";
import {
  anonClient,
  cleanUp,
  completeDraft,
  createAdmin,
  loudounAuthority,
  retirePermits,
  serviceClient,
} from "../helpers/supabase";

// Contact research against the real database. Every name and number is made up.
const service = serviceClient();
const RUN = `CON-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let customer: Awaited<ReturnType<typeof subscribedCompany>>;
let delivered: Awaited<ReturnType<typeof qualifiedLead>>;

beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
  customer = await subscribedCompany(`${RUN} Cleaning`, users);
  delivered = await qualifiedLead(admin, `${RUN}-SENT`, `${RUN} Practice`);
  await sendReport(admin, [delivered.id], customer.id);
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

async function permit(suffix: string, address: string) {
  const authority = await loudounAuthority();
  const { data, error } = await service
    .from("permits")
    .insert({
      permit_number: `${RUN}-${suffix}`,
      issuing_authority_id: authority.id,
      address,
      city: "Ashburn",
      county_id: authority.county_id,
      project_type: "tenant_improvement",
      issue_date: "2026-02-24",
      description: "Automated test record.",
      source_url: "https://records.example.com/1",
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

/** A business confirmed as the owner at the permit, which needs no outside evidence. */
async function confirmed(permitId: string, name: string, businessId: string | null = null) {
  const added = await admin.client.rpc("add_business_candidate", {
    p_permit_id: permitId,
    p_business_id: businessId as string,
    p_values: { name, role: "unknown" },
  });
  if (added.error) throw added.error;
  const { candidateId } = added.data as { candidateId: string };
  const row = async () =>
    (await service.from("business_candidates").select("*").eq("id", candidateId).single()).data!;
  const decide = async (status: string) =>
    admin.client.rpc("decide_business_candidate", {
      p_candidate_id: candidateId,
      p_version: (await row()).updated_at,
      p_status: status,
      p_role: "owner",
      p_note: "Test",
    });
  expect((await decide("confirmed")).data).toBe("saved");
  return { permitId, candidateId, businessId: (await row()).business_id, decide };
}

const today = new Date().toISOString().slice(0, 10);
const values = (over: Record<string, unknown> = {}) => ({
  kind: "phone",
  value: "703-555-0121",
  sourceKind: "business_website",
  sourceUrl: "https://business.example.com/contact",
  namesLocation: true,
  observedOn: today,
  ...over,
});

async function add(at: { permitId: string; businessId: string }, over: Record<string, unknown> = {}) {
  const { data, error } = await admin.client.rpc("add_business_contact", {
    p_permit_id: at.permitId,
    p_business_id: at.businessId,
    p_values: values(over),
  });
  if (error) throw error;
  return data as { status: string; contactId?: string };
}

const contact = async (id: string) =>
  (await service.from("business_contacts").select("*").eq("id", id).single()).data!;

/** The contacts as the panel for that permit would show them. */
async function shown(permitId: string) {
  const identity = await loadPermitIdentity(admin.client, { id: permitId, description: "" }, null);
  const groups: Group[] = identity.candidates.map((c) => c.group);
  const all = await loadContacts(admin.client, permitId, groups);
  return all.get(groups[0].rootId)!.contacts;
}

const untouched = async () => {
  const rows = await Promise.all([
    service.from("leads").select("*").eq("id", delivered.id),
    service.from("lead_contacts").select("*").eq("lead_id", delivered.id).order("value"),
    service.from("lead_assignments").select("*").eq("lead_id", delivered.id),
    service.from("report_send_items").select("*").eq("lead_id", delivered.id),
    service.from("billing_periods").select("*").eq("company_id", customer.id),
  ]);
  return rows.map((r) => r.data);
};

describe("recording a contact", () => {
  it("needs a confirmed business, a source and a new value", async () => {
    const permitId = await permit("A", `${RUN} 1 Juniper Way`);
    const at = await confirmed(permitId, `${RUN} Alpha`);
    const before = await untouched();
    const saved = await add(at);
    expect(saved.status).toBe("saved");
    expect((await add(at, { value: "(703) 555 0121" })).status).toBe("exists");
    expect(await shown(permitId)).toMatchObject([{ status: "supported", sources: [{ kind: "business_website" }] }]);
    expect(await untouched()).toEqual(before);

    await at.decide("rejected");
    expect((await add(at, { value: "703-555-0122" })).status).toBe("unconfirmed");
    // What was recorded stays visible, so it can still be erased.
    expect(await shown(permitId)).toHaveLength(1);
  });

  it("refuses a bad value, a future date and a removed permit", async () => {
    const permitId = await permit("B", `${RUN} 2 Juniper Way`);
    const at = await confirmed(permitId, `${RUN} Beta`);
    await expect(add(at, { value: "555" })).rejects.toMatchObject({ code: "23514" });
    await expect(add(at, { observedOn: "2099-01-01" })).rejects.toMatchObject({ code: "23514" });
    await expect(add(at, { sourceUrl: "" })).rejects.toMatchObject({ code: "23514" });
    await service.from("permits").update({ removed_at: new Date().toISOString() }).eq("id", permitId);
    expect((await add(at)).status).toBe("removed");
  });

  it("goes to review when the address is corrected and confirmed again", async () => {
    const permitId = await permit("C", `${RUN} 3 Juniper Way`);
    const at = await confirmed(permitId, `${RUN} Gamma`);
    await add(at);
    await service.from("permits").update({ address: `${RUN} 33 Juniper Way` }).eq("id", permitId);
    await at.decide("confirmed");
    expect(await shown(permitId)).toMatchObject([{ status: "needs_review" }]);
  });

  it("keeps a rejection until an admin restores it", async () => {
    const permitId = await permit("D", `${RUN} 4 Juniper Way`);
    const at = await confirmed(permitId, `${RUN} Delta`);
    const id = (await add(at)).contactId!;
    const flag = async (flag: string, reason: string, version?: string) =>
      admin.client.rpc("flag_contact", {
        p_contact_id: id,
        p_version: version ?? (await contact(id)).updated_at,
        p_flag: flag,
        p_reason: reason,
      });
    const seen = (await contact(id)).updated_at;
    expect((await flag("do_not_contact", "Asked us not to")).data).toBe("saved");
    expect((await flag("none", "x", seen)).data).toBe("stale");
    expect((await flag("none", " ")).error?.code).toBe("23514");
    await admin.client.rpc("add_contact_source", { p_permit_id: permitId, p_contact_id: id, p_values: values() });
    expect(await shown(permitId)).toMatchObject([{ status: "do_not_contact" }]);
    await flag("none", "Said it is fine now");
    expect(await shown(permitId)).toMatchObject([{ status: "supported" }]);
  });
});

describe("verification stays on the lead", () => {
  it("shows Human verified only where a lead verified that value at that location", async () => {
    const name = `${RUN} Chain`;
    const first = await permit("E1", `${RUN} 5 Juniper Way`);
    const second = await permit("E2", `${RUN} 6 Juniper Way`);
    const one = await confirmed(first, name);
    const two = await confirmed(second, "", one.businessId);
    await add(one);
    // The website alone doesn't name the second location.
    expect(await shown(second)).toMatchObject([{ status: "supported" }]);

    const draft = completeDraft(name);
    draft.contacts.phone = { ...draft.contacts.phone, value: "703.555.0121" };
    const saved = await admin.client.rpc("save_research", {
      p_permit_id: first,
      p_version: null as never,
      p_values: draft,
    });
    if (saved.error) throw saved.error;
    expect(await shown(first)).toMatchObject([{ status: "verified" }]);
    // The same number at another location carries no verification.
    expect((await shown(second))[0].status).not.toBe("verified");
    expect((await shown(second))[0].onLeads).toEqual([]);

    // Changing the lead's value takes the verification away again.
    const { leadId } = saved.data as { leadId: string };
    draft.contacts.phone = { ...draft.contacts.phone, value: "703-555-0199", state: "not_researched", confirmation: "keep" };
    const changed = await admin.client.rpc("save_research", {
      p_permit_id: first,
      p_version: await leadVersion(leadId),
      p_values: draft,
    });
    if (changed.error) throw changed.error;
    expect((await shown(first))[0].status).not.toBe("verified");
    expect(two.businessId).toBe(one.businessId);
  });

  it("warns when the number is on a lead under another name", async () => {
    const address = `${RUN} 7 Juniper Way`;
    const first = await permit("F1", address);
    const at = await confirmed(first, `${RUN} One Name`);
    await add(at, { value: "703-555-0140" });
    const draft = completeDraft(`${RUN} Another Name`);
    draft.contacts.phone = { ...draft.contacts.phone, value: "703-555-0140" };
    const saved = await admin.client.rpc("save_research", {
      p_permit_id: await permit("F2", address),
      p_version: null as never,
      p_values: draft,
    });
    if (saved.error) throw saved.error;
    const [row] = await shown(first);
    expect(row.otherName?.name).toBe(`${RUN} Another Name`);
    expect(row.status).not.toBe("verified");
  });
});

describe("erasing a person", () => {
  it("removes their details and direct number everywhere and keeps only that it happened", async () => {
    const permitId = await permit("G", `${RUN} 8 Juniper Way`);
    const at = await confirmed(permitId, `${RUN} Erase`);
    const person = (
      await add(at, { kind: "person", value: "Robin Invented", jobTitle: "Facilities lead", statesTitle: true })
    ).contactId!;
    const direct = (await add(at, { value: "703-555-0155", personId: person })).contactId!;
    const main = (await add(at, { value: "703-555-0156" })).contactId!;
    const seen = (await contact(person)).updated_at;
    expect((await admin.client.rpc("erase_contact", { p_contact_id: person, p_version: seen })).data).toBe("saved");

    for (const id of [person, direct]) {
      expect(await contact(id)).toMatchObject({ value: "", job_title: "", flag_reason: "" });
      expect((await service.from("contact_sources").select("id").eq("contact_id", id)).data).toEqual([]);
    }
    expect((await contact(main)).value).toBe("703-555-0156");
    const events = await service.from("contact_events").select("*").eq("business_id", at.businessId);
    expect(JSON.stringify(events.data)).not.toMatch(/Robin|Facilities|0155/);
    expect(events.data!.map((e) => e.kind)).toContain("erased");
    expect((await shown(permitId)).map((c) => c.id)).toEqual([main]);
  });
});

describe("searching and merging", () => {
  it("queues confirmed businesses and remembers finding nothing", async () => {
    const at = await confirmed(await permit("H", `${RUN} 9 Juniper Way`), `${RUN} Quiet`);
    const queued = async () => (await loadContactQueue(admin.client)).some((q) => q.rootId === at.businessId);
    expect(await queued()).toBe(true);
    const search = (recheck: string) =>
      admin.client.rpc("record_contact_search", {
        p_business_id: at.businessId,
        p_status: "nothing_found",
        p_recheck_on: recheck,
        p_note: "",
      });
    expect((await search("2000-01-01")).error?.code).toBe("23514");
    expect((await search("2099-01-01")).data).toBe("saved");
    expect(await queued()).toBe(false);

    // Found, then set aside: there is nothing usable, so it is searched again.
    const id = (await add(at, { value: "703-555-0171" })).contactId!;
    expect(await queued()).toBe(false);
    const flagged = await admin.client.rpc("flag_contact", {
      p_contact_id: id,
      p_version: (await contact(id)).updated_at,
      p_flag: "rejected",
      p_reason: "Wrong",
    });
    expect(flagged.data).toBe("saved");
    expect(await queued()).toBe(true);
  });

  it("shows merged records' contacts together and separates them again", async () => {
    const permitId = await permit("M", `${RUN} 10 Juniper Way`);
    const a = await confirmed(permitId, `${RUN} Merge A`);
    const b = await confirmed(await permit("M2", `${RUN} 11 Juniper Way`), `${RUN} Merge B`);
    await add(a, { value: "703-555-0161" });
    await add(b, { value: "703-555-0162" });
    await admin.client.rpc("merge_businesses", { p_from: b.businessId, p_into: a.businessId });
    expect(await shown(permitId)).toHaveLength(2);
    await admin.client.rpc("unmerge_business", { p_id: b.businessId });
    expect(await shown(permitId)).toHaveLength(1);
  });
});

describe("who may see and change it", () => {
  it("is closed to customers, visitors and direct writes", async () => {
    const at = await confirmed(await permit("L", `${RUN} 12 Juniper Way`), `${RUN} Locked`);
    const id = (await add(at)).contactId!;
    for (const client of [customer.client, anonClient()]) {
      const calls = await Promise.all([
        client.rpc("contact_context", { p_permit_id: at.permitId }),
        client.rpc("add_business_contact", { p_permit_id: at.permitId, p_business_id: at.businessId, p_values: values() }),
        client.rpc("add_contact_source", { p_permit_id: at.permitId, p_contact_id: id, p_values: values() }),
        client.rpc("flag_contact", { p_contact_id: id, p_version: new Date().toISOString(), p_flag: "rejected", p_reason: "x" }),
        client.rpc("erase_contact", { p_contact_id: id, p_version: new Date().toISOString() }),
        client.rpc("record_contact_search", { p_business_id: at.businessId, p_status: "found", p_recheck_on: null as never, p_note: "" }),
      ]);
      for (const result of calls) expect(result.error?.code).toBe("42501");
    }
    expect((await customer.client.from("business_contacts").select("*")).data).toEqual([]);
    expect((await service.from("business_contacts").update({ value: "703-555-0000" }).eq("id", id)).error?.code).toBe("42501");
    expect(ownerUpdate("contact_sources", { names_location: false }, { contact_id: id }).error).not.toBeNull();
    expect(ownerDelete("contact_sources", { contact_id: id }).error).not.toBeNull();
    expect(ownerUpdate("contact_events", { detail: "x" }, { contact_id: id }).error).not.toBeNull();
  });
});
