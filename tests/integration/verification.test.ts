import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { holdsContact, holdsTitledName } from "@/lib/validation/verification";
import { ownerDelete, ownerUpdate, ownerWrite } from "../helpers/database";
import {
  cleanUp,
  completeDraft,
  createAdmin,
  createConfirmedUser,
  anonClient,
  loudounAuthority,
  PASSWORD,
  retirePermits,
  serviceClient,
  uniqueEmail,
} from "../helpers/supabase";

// Recording what was verified. Every business, person and number here is made up.
const service = serviceClient();
const RUN = `VER-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;

beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

async function permit(suffix: string) {
  const authority = await loudounAuthority();
  const { data, error } = await service
    .from("permits")
    .insert({
      permit_number: `${RUN}-${suffix}`,
      issuing_authority_id: authority.id,
      address: `${RUN} ${suffix} Street Suite 100`,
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

const check = (permitId: string, values: Record<string, string>, client = admin.client) =>
  client.rpc("record_verification", {
    p_permit_id: permitId,
    p_values: {
      dimension: "business",
      outcome: "confirmed",
      method: "phone_conversation",
      spokeWith: "front_desk",
      nameSeen: "Test Dental",
      observedOn: "2026-01-05",
      ...values,
    },
  });

const history = async (permitId: string) =>
  (await service.from("verification_records").select("*").eq("permit_id", permitId).order("seq")).data!;

describe("the verification list", () => {
  it("adds permits by number once, and names what it couldn't find", async () => {
    const id = await permit("listed");
    const numbers = [`${RUN}-listed`.toLowerCase(), `${RUN}-nothing`];
    const first = await admin.client.rpc("queue_for_verification", { p_numbers: numbers });
    expect(first.data).toEqual({ added: 1, already: 0, missing: [`${RUN}-nothing`] });
    const second = await admin.client.rpc("queue_for_verification", { p_numbers: numbers });
    expect(second.data).toMatchObject({ added: 0, already: 1 });
    expect(await history(id)).toMatchObject([{ dimension: "queued", outcome: "added", actor_email: admin.email }]);
  });
});

describe("a record", () => {
  it("keeps who, how, when and what was recorded before", async () => {
    const id = await permit("kept");
    expect((await check(id, { outcome: "unable", nameSeen: "" })).data).toBe("saved");
    expect((await check(id, {})).data).toBe("saved");
    expect(await history(id)).toMatchObject([
      { outcome: "unable", previous_outcome: "", method: "phone_conversation" },
      { outcome: "confirmed", previous_outcome: "unable", actor_id: admin.userId, observed_on: "2026-01-05" },
    ]);
  });

  it.each([
    ["a website confirming", { method: "public_source", sourceUrl: "https://example.com" }],
    ["nobody who answered", { spokeWith: "" }],
    ["a typed name for the role", { spokeWith: "Jo Sample" }],
    ["a titled name in the note", { note: "Ask for Mr. Sample" }],
    ["a phone number in the note", { note: "Reach them on 703-555-0112" }],
    ["an email in a name", { nameSeen: "desk@example.com" }],
    ["a conflict without saying what", { outcome: "conflicting" }],
    ["a future date", { observedOn: "2999-01-01" }],
  ])("is refused for %s", async (_label, values) => {
    const id = await permit(`refused-${_label.replaceAll(" ", "-")}`);
    expect((await check(id, values)).error?.code).toBe("23514");
    expect(await history(id)).toEqual([]);
  });

  it("is read as holding a contact by the database and the form alike", async () => {
    const id = await permit("alike");
    for (const note of ["703.555.0112", "+1 (703) 555-0112", "a@b.co", "Suite 100, 43000 Test Drive", "BLDC-2001-000001", "ask for dr. Sample", "Test Dr Suite 4", "Dr. Sample owns it"]) {
      const refused = Boolean((await check(id, { note })).error);
      expect(refused, note).toBe(holdsContact(note) || holdsTitledName(note));
    }
  });

  it("can't be edited or removed, by anyone", async () => {
    const id = await permit("permanent");
    await check(id, {});
    const [row] = await history(id);
    for (const client of [admin.client, service]) {
      expect((await client.from("verification_records").update({ note: "x" }).eq("id", row.id)).error?.code).toBe("42501");
      expect((await client.from("verification_records").delete().eq("id", row.id)).error?.code).toBe("42501");
    }
    expect(ownerUpdate("verification_records", { note: "x" }, { id: row.id }).error).not.toBeNull();
    expect(ownerDelete("verification_records", { id: row.id }).error).not.toBeNull();
    expect(ownerWrite("truncate public.verification_records").error).not.toBeNull();
    expect(await history(id)).toEqual([row]);
  });

  it("can't be made by a customer or a visitor", async () => {
    const id = await permit("outsider");
    const email = uniqueEmail("outsider");
    users.push(await createConfirmedUser(email));
    const customer = anonClient();
    await customer.auth.signInWithPassword({ email, password: PASSWORD });
    for (const client of [customer, anonClient()]) {
      expect((await check(id, {}, client)).error?.code).toBe("42501");
      expect((await client.rpc("queue_for_verification", { p_numbers: [`${RUN}-outsider`] })).error?.code).toBe("42501");
      const assessed = await client.rpc("assess_value", {
        p_permit_id: id,
        p_values: { tags: ["commercial"], rationale: "x", source: "researcher" },
      });
      expect(assessed.error?.code).toBe("42501");
    }
    expect(await history(id)).toEqual([]);
  });
});

describe("what verification changes", () => {
  async function draftLead(permitId: string, name: string) {
    const draft = completeDraft(name);
    draft.contacts.phone = { ...draft.contacts.phone, value: "703-555-0142", state: "not_researched" };
    const saved = await admin.client.rpc("save_research", {
      p_permit_id: permitId,
      p_version: null as never,
      p_values: draft,
    });
    if (saved.error) throw saved.error;
    return (saved.data as { leadId: string }).leadId;
  }

  const review = async (leadId: string) =>
    (await admin.client.rpc("lead_review", { p_lead_id: leadId })).data![0];

  it("never verifies a lead's contact or qualifies it", async () => {
    const id = await permit("unqualified");
    const lead = await draftLead(id, `${RUN} Unqualified Dental`);
    const before = await review(lead);
    for (const dimension of ["business", "address", "suite", "occupancy", "contact", "opportunity"]) {
      expect((await check(id, { dimension, contactType: dimension === "contact" ? "phone" : "" })).data).toBe("saved");
    }
    const after = await review(lead);
    expect(after.missing).toEqual(before.missing);
    expect(after.missing.length).toBeGreaterThan(0);
    expect(after.qualified_at).toBeNull();
    const contacts = await service.from("lead_contacts").select("state").eq("lead_id", lead).eq("type", "phone");
    expect(contacts.data).toEqual([{ state: "not_researched" }]);
  });

  it("raises a recorded conflict against the lead until a newer record settles it", async () => {
    const id = await permit("conflict");
    const lead = await draftLead(id, `${RUN} Conflict Dental`);
    await check(id, { dimension: "suite", outcome: "conflicting", note: "The website gives another suite." });
    expect(JSON.stringify((await review(lead)).concerns)).toContain("recorded the suite as conflicting");
    await check(id, { dimension: "suite", outcome: "supported", method: "public_source", spokeWith: "", sourceUrl: "https://example.com" });
    expect(JSON.stringify((await review(lead)).concerns)).toContain("recorded the suite as conflicting");
    await check(id, { dimension: "suite", suiteSeen: "100" });
    expect(JSON.stringify((await review(lead)).concerns)).not.toContain("recorded the suite");
  });
});

describe("trying and getting no answer", () => {
  it("is kept, and is only ever an unanswered attempt", async () => {
    const id = await permit("attempt");
    const tried = { dimension: "attempt", outcome: "unable", method: "no_phone_answer", spokeWith: "", nameSeen: "" };
    expect((await check(id, tried)).data).toBe("saved");
    expect((await check(id, { ...tried, outcome: "rejected", note: "x" })).error?.code).toBe("23514");
    expect((await check(id, { method: "no_email_reply" })).error?.code).toBe("23514");
    expect(await history(id)).toHaveLength(1);
  });
});

describe("adding a business to a permit", () => {
  it("doesn't list the same name twice, however it's written", async () => {
    const id = await permit("same-name");
    const add = async (name: string) =>
      (
        await admin.client.rpc("add_business_candidate", {
          p_permit_id: id,
          p_business_id: null as never,
          p_values: { name, role: "unknown" },
        })
      ).data;
    expect(await add(`${RUN} Wellness & Recovery`)).toMatchObject({ status: "saved" });
    expect(await add(`${RUN}  wellness and recovery, LLC`)).toEqual({ status: "exists" });
    expect(await add(`${RUN} Other Clinic`)).toMatchObject({ status: "saved" });
  });
});

describe("a value assessment", () => {
  it("is kept beside qualification, and only with known judgements", async () => {
    const id = await permit("value");
    const assess = (tags: string[]) =>
      admin.client.rpc("assess_value", {
        p_permit_id: id,
        p_values: { tags, rationale: "New exam rooms.", source: "researcher" },
      });
    expect((await assess(["medical_office", "worth_research"])).data).toBe("saved");
    expect((await assess(["guaranteed_sale"])).error?.code).toBe("23514");
    const rows = await service.from("value_assessments").select("tags, source, actor_email").eq("permit_id", id);
    expect(rows.data).toEqual([
      { tags: expect.arrayContaining(["medical_office", "worth_research"]), source: "researcher", actor_email: admin.email },
    ]);
  });
});
