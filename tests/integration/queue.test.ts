import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readCountyReport } from "@/lib/permits/county";
import { loadReview } from "@/lib/review/load";
import { requirements, standingOf, suggest, viewOf } from "@/lib/review/standing";
import { ownerUpdate, ownerWrite } from "../helpers/database";
import { leadVersion, qualifiedLead, send, subscribedCompany } from "../helpers/sent-lead";
import {
  anonClient,
  cleanUp,
  completeDraft,
  createAdmin,
  loudounAuthority,
  retirePermits,
  saveSettings,
  serviceClient,
  subscribe,
  unsubscribe,
} from "../helpers/supabase";
import { countyReport, countyRow } from "../helpers/xlsx";

// The M23 work queue against the real database. Every name and number is made up.
const service = serviceClient();
const RUN = `QU-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let companies: Awaited<ReturnType<typeof subscribedCompany>>[];
let next = 0;

beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
  companies = [];
  for (let i = 0; i < 4; i += 1) {
    companies.push(await subscribedCompany(`${RUN} Cleaning ${i}`, users));
  }
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

async function permit() {
  const authority = await loudounAuthority();
  const n = next++;
  const { data, error } = await service
    .from("permits")
    .insert({
      permit_number: `${RUN}-${n}`,
      issuing_authority_id: authority.id,
      address: `${200 + n} ${RUN} Way`,
      city: "Ashburn",
      county_id: authority.county_id,
      project_type: "tenant_improvement",
      issue_date: "2026-02-24",
      description: "Automated test record.",
      source_url: "https://records.test.example/1",
    })
    .select("id, permit_number, address")
    .single();
  if (error) throw error;
  return data;
}

/** A researched, unqualified lead with everything a draft can hold. */
async function draft(over: Record<string, unknown> = {}) {
  const at = await permit();
  const name = `${RUN} Practice ${next}`;
  const saved = await admin.client.rpc("save_research", {
    p_permit_id: at.id,
    p_version: null as never,
    p_values: { ...completeDraft(name), ...over },
  });
  if (saved.error) throw saved.error;
  return { id: (saved.data as { leadId: string }).leadId, permitId: at.id, name, permit: at };
}

const review = async (leadId: string) => (await loadReview(admin.client, leadId))[0];

async function approve(leadId: string, seen?: { version: string; checked: string }) {
  const at = seen ?? (await review(leadId));
  const { data, error } = await admin.client.rpc("approve_lead", {
    p_lead_id: leadId,
    p_version: at.version,
    p_checked: at.checked,
  });
  if (error) throw error;
  return (data as { status: string }).status;
}

async function assignAll(leadId: string, companyIds: string[], seen?: string) {
  const { data, error } = await admin.client.rpc("assign_companies", {
    p_lead_id: leadId,
    p_version: seen ?? (await leadVersion(leadId)),
    p_companies: companyIds,
  });
  if (error) throw error;
  return data;
}

const holders = async (leadId: string) =>
  (await service.from("lead_assignments").select("company_id").eq("lead_id", leadId)).data!
    .map((a) => a.company_id)
    .toSorted();

const eventsOf = async (leadId: string, kind: string) =>
  (await service.from("lead_events").select("id").eq("lead_id", leadId).eq("kind", kind)).data!.length;

const kinds = async (leadId: string) =>
  (await review(leadId)).concerns.filter((c) => !c.reviewedAt).map((c) => c.kind);

async function check(leadId: string, note = "Called and checked") {
  for (const concern of (await review(leadId)).concerns.filter((c) => !c.reviewedAt)) {
    const { data, error } = await admin.client.rpc("review_concern", {
      p_lead_id: leadId,
      p_kind: concern.kind,
      p_signature: concern.signature,
      p_note: note,
    });
    if (error) throw error;
    expect(data).toBe("saved");
  }
}

/** A candidate at the permit, decided as asked. */
async function candidate(permitId: string, name: string, status: "confirmed" | "rejected") {
  const added = await admin.client.rpc("add_business_candidate", {
    p_permit_id: permitId,
    p_business_id: null as never,
    p_values: { name, role: "unknown" },
  });
  if (added.error) throw added.error;
  const { candidateId } = added.data as { candidateId: string };
  if (status === "confirmed") {
    // An occupant needs an outside source naming it at the address.
    const evidence = await admin.client.rpc("add_identity_evidence", {
      p_candidate_id: candidateId,
      p_values: {
        kind: "business_website",
        sourceUrl: "https://business.example.com",
        statement: "Lists this address.",
        namesAddress: true,
        observedOn: new Date().toISOString().slice(0, 10),
      },
    });
    if (evidence.error) throw evidence.error;
  }
  const row = (await service.from("business_candidates").select("*").eq("id", candidateId).single()).data!;
  const decided = await admin.client.rpc("decide_business_candidate", {
    p_candidate_id: candidateId,
    p_version: row.updated_at,
    p_status: status,
    p_role: "occupant",
    p_note: "Test",
  });
  expect(decided.data).toBe("saved");
  return row.business_id;
}

describe("evaluating", () => {
  it("says which of the nine each lead lacks, and never qualifies on its own", async () => {
    const complete = completeDraft("x");
    const cases = [
      ["businessType", { businessType: "" }],
      ["address", { addressConfirmation: "none" }],
      ["askFor", { askForTitle: "" }],
      ["opportunity", { reason: "", evidenceConfirmation: "none" }],
      ["opportunity", { evidenceConfirmation: "none" }],
      ["contact", { contacts: { ...complete.contacts, phone: { ...complete.contacts.phone, state: "not_researched" } } }],
    ] as const;
    for (const [key, over] of cases) {
      const l = await draft(over);
      const found = await review(l.id);
      expect(found.missing).toEqual([key]);
      expect(standingOf(found)).toBe("not_qualified");
      expect(viewOf(found)).toBe("missing");
      expect(requirements(found).filter((r) => !r.met).map((r) => r.key)).toEqual([key]);
      expect(await approve(l.id)).toBe("incomplete");
      expect((await review(l.id)).qualifiedAt).toBeNull();
    }
    const none = { value: "", state: "not_researched", confirmation: "keep" };
    const unnamed = await draft({
      businessName: "",
      contacts: { phone: none, email: none },
      addressConfirmation: "none",
      evidenceConfirmation: "none",
    });
    expect((await review(unnamed.id)).missing).toContain("business");

    const ready = await draft();
    const first = await review(ready.id);
    expect(first.missing).toEqual([]);
    expect(standingOf(first)).toBe("awaiting_review");
    expect(await review(ready.id)).toEqual(first);
    expect(first.facts.addressBy).toBe(admin.email);
    expect(first.facts.contacts.find((c) => c.state === "verified")).toMatchObject({ by: admin.email });
    expect(await eventsOf(ready.id, "qualified")).toBe(0);
  });

  it("qualifies once, when an admin approves", async () => {
    const l = await draft();
    const seen = await review(l.id);
    expect(await approve(l.id, seen)).toBe("qualified");
    expect(await approve(l.id, seen)).toBe("stale");
    expect(await eventsOf(l.id, "qualified")).toBe(1);
    expect(standingOf(await review(l.id))).toBe("qualified");
  });

  it("lets one of two approvals at once through", async () => {
    const l = await draft();
    const seen = await review(l.id);
    const both = await Promise.all([approve(l.id, seen), approve(l.id, seen)]);
    expect(both.toSorted()).toEqual(["qualified", "stale"]);
    expect(await eventsOf(l.id, "qualified")).toBe(1);
  });

  it("refuses an approval once the permit behind it has changed", async () => {
    const l = await draft();
    const seen = await review(l.id);
    const changed = await service.from("permits").update({ applicant: "Someone else" }).eq("id", l.permitId);
    expect(changed.error).toBeNull();
    expect(await approve(l.id, seen)).toBe("stale");
    expect((await review(l.id)).qualifiedAt).toBeNull();
  });

  it("returns a corrected qualified lead to the missing list", async () => {
    const l = await qualifiedLead(admin, `${RUN}-C`, `${RUN} Corrected`);
    const version = (await service.from("permits").select("updated_at").eq("id", l.permitId).single()).data!;
    const corrected = await admin.client.rpc("correct_permit", {
      p_id: l.permitId,
      p_version: version.updated_at,
      p_reason: "County fixed the street",
      p_values: { address: `999 ${RUN} Other Way` },
    });
    expect(corrected.data).toBe("corrected");
    const found = await review(l.id);
    expect(found.qualifiedAt).toBeNull();
    expect(found.missing).toContain("address");
    expect(viewOf(found)).toBe("missing");
  });
});

/** The same draft with a phone of its own. */
function withPhone(draft: ReturnType<typeof completeDraft>, value: string) {
  draft.contacts.phone.value = value;
  return draft;
}

describe("concerns", () => {
  it("holds approval when identity research rejected the business, until checked", async () => {
    const l = await draft();
    await candidate(l.permitId, l.name, "rejected");
    expect(await kinds(l.id)).toEqual(["identity_rejected"]);
    expect(viewOf(await review(l.id))).toBe("review");
    expect((await review(l.id)).missing).toEqual([]);
    expect(await approve(l.id)).toBe("review");
    expect(await assignAll(l.id, [companies[0].id])).toBe("review");

    const [concern] = (await review(l.id)).concerns;
    const say = (note: string, signature = concern.signature) =>
      admin.client.rpc("review_concern", {
        p_lead_id: l.id,
        p_kind: concern.kind,
        p_signature: signature,
        p_note: note,
      });
    expect((await say("  ")).error).not.toBeNull();
    expect((await say("Checked", "older facts")).data).toBe("stale");
    expect((await say("Checked")).data).toBe("saved");
    expect((await say("Checked again")).data).toBe("saved");
    const events = await service.from("lead_concern_events").select("*").eq("lead_id", l.id);
    expect(events.data).toMatchObject([{ note: "Checked", actor_email: admin.email }]);
    expect(await approve(l.id)).toBe("qualified");
  });

  it("notices a different business confirmed at the permit", async () => {
    const l = await draft();
    await candidate(l.permitId, `${RUN} Somebody Else`, "confirmed");
    expect(await kinds(l.id)).toEqual(["different_business"]);
    await candidate(l.permitId, l.name, "confirmed");
    expect(await kinds(l.id)).toEqual([]);
  });

  it("notices the same business under another of its names at one location", async () => {
    const first = await qualifiedLead(admin, `${RUN}-N`, `${RUN} Northgate`);
    const second = await admin.client.rpc("save_research", {
      p_permit_id: (await permit()).id,
      p_version: null as never,
      p_values: withPhone(completeDraft(`${RUN} Northgate Trading`), "703-555-0187"),
    });
    const other = (second.data as { leadId: string }).leadId;
    const sameAddress = ownerUpdate("permits", { address: `${RUN}-N Street` }, {
      id: (await review(other)).permitId,
    });
    expect(sameAddress.error).toBeNull();
    expect(await kinds(other)).toEqual([]);
    const business = await candidate(first.permitId, `${RUN} Northgate`, "confirmed");
    const row = (await service.from("businesses").select("updated_at").eq("id", business).single()).data!;
    const described = await admin.client.rpc("describe_business", {
      p_id: business,
      p_version: row.updated_at,
      p_values: { name: `${RUN} Northgate`, otherNames: [`${RUN} Northgate Trading`] },
    });
    expect(described.error).toBeNull();
    expect(await kinds(other)).toContain("other_name_duplicate");
    expect(await kinds(first.id)).toContain("other_name_duplicate");
  });

  it("won't let the research screen qualify the same business under another name", async () => {
    const first = await qualifiedLead(admin, `${RUN}-Q`, `${RUN} Southgate`);
    // At the same address before it is researched: moving it would clear the confirmations.
    const there = (await permit()).id;
    ownerUpdate("permits", { address: `${RUN}-Q Street` }, { id: there });
    const second = await admin.client.rpc("save_research", {
      p_permit_id: there,
      p_version: null as never,
      p_values: completeDraft(`${RUN} Southgate Trading`),
    });
    const other = (second.data as { leadId: string }).leadId;
    const business = await candidate(first.permitId, `${RUN} Southgate`, "confirmed");
    const row = (await service.from("businesses").select("updated_at").eq("id", business).single())
      .data!;
    await admin.client.rpc("describe_business", {
      p_id: business,
      p_version: row.updated_at,
      p_values: { name: `${RUN} Southgate`, otherNames: [`${RUN} Southgate Trading`] },
    });
    const qualify = async () =>
      (
        await admin.client.rpc("qualify_lead", {
          p_lead_id: other,
          p_version: (await service.from("leads").select("updated_at").eq("id", other).single())
            .data!.updated_at,
        })
      ).data;
    expect(await qualify()).toEqual({ status: "duplicate_name", leadId: first.id });
    // Someone who finds it is a different business says so, and it goes through.
    await check(other, "Separate companies, confirmed by the landlord");
    expect(await qualify()).toEqual({ status: "qualified" });
  });

  it("flags a verified number marked do not contact, and notes it when erased", async () => {
    const number = `703-555-0${String(Date.now() % 1000).padStart(3, "0")}`;
    const l = await draft({
      contacts: {
        phone: { value: `${number} ext 4`, state: "verified", confirmation: "now" },
        email: { value: "", state: "not_researched", confirmation: "now" },
      },
    });
    expect(await approve(l.id)).toBe("qualified");
    await send(admin, l.id, companies[0].id);
    const delivered = async () =>
      (await service.from("lead_assignments").select("*").eq("lead_id", l.id)).data;
    const before = await delivered();

    const business = await candidate(l.permitId, l.name, "confirmed");
    const added = await admin.client.rpc("add_business_contact", {
      p_permit_id: l.permitId,
      p_business_id: business,
      p_values: {
        kind: "phone",
        value: number,
        sourceKind: "business_website",
        sourceUrl: "https://business.example.com",
        namesLocation: true,
        observedOn: new Date().toISOString().slice(0, 10),
      },
    });
    const { contactId } = added.data as { contactId: string };
    const contact = async () =>
      (await service.from("business_contacts").select("*").eq("id", contactId).single()).data!;
    expect(await kinds(l.id)).toEqual([]);
    const flagged = await admin.client.rpc("flag_contact", {
      p_contact_id: contactId,
      p_version: (await contact()).updated_at,
      p_flag: "do_not_contact",
      p_reason: "Asked us not to call",
    });
    expect(flagged.data).toBe("saved");
    expect(await kinds(l.id)).toEqual(["contact_flagged"]);
    await check(l.id);
    expect(await kinds(l.id)).toEqual([]);

    const erased = await admin.client.rpc("erase_contact", {
      p_contact_id: contactId,
      p_version: (await contact()).updated_at,
    });
    expect(erased.data).toBe("saved");
    // The refusal outlives the erasure, so it is still said (M26).
    expect((await kinds(l.id)).toSorted()).toEqual(["contact_erased", "contact_flagged"]);
    const kept = await service.from("lead_concern_events").select("*").eq("lead_id", l.id);
    expect(JSON.stringify(kept.data)).not.toContain(number);
    // Nothing already sent is touched, and the lead stays qualified.
    expect(await delivered()).toEqual(before);
    expect((await review(l.id)).qualifiedAt).not.toBeNull();
  });

  it("notices a newer county row nobody has reviewed", async () => {
    const l = await qualifiedLead(admin, `${RUN}-Y`, `${RUN} County`);
    const authority = await loudounAuthority();
    const file = countyReport(countyRow(`${RUN}-Y`));
    const source = "https://records.example.com/report";
    const read = await readCountyReport(file, { id: authority.id, countyId: authority.county_id }, source);
    if (!read.ok) throw new Error(read.error);
    const imported = await admin.client.rpc("import_county_permits", {
      p_rows: read.rows.map(({ row, permitNumber, kind, record, compare }) => ({
        row,
        permit_number: permitNumber,
        kind,
        record,
        compare,
      })),
      p_commit: true,
      p_file_name: `${RUN}.xlsx`,
      p_file_sha256: createHash("sha256").update(file).digest("hex"),
      p_authority_id: authority.id,
      p_source_url: source,
    });
    expect(imported.error).toBeNull();
    expect(await kinds(l.id)).toEqual(["county_changed"]);
  });

  it("keeps its history from being changed, even by the database owner", async () => {
    expect(ownerWrite("delete from public.lead_concern_events").error).not.toBeNull();
    expect(ownerWrite("update public.lead_concern_events set note = 'x'").error).not.toBeNull();
    const byServer = await service
      .from("lead_concern_events")
      .insert({ lead_id: users[0], kind: "county_changed", signature: "x", action: "reviewed" });
    expect(byServer.error?.code).toBe("42501");
  });
});

describe("matching", () => {
  const mine = async (leadId: string) => {
    const found = await review(leadId);
    // Other test files have companies of their own.
    return { ...found, companies: found.companies.filter((c) => c.name.startsWith(RUN)) };
  };
  const problemOf = async (leadId: string, companyId: string) =>
    (await mine(leadId)).companies.find((c) => c.company_id === companyId)?.problem;

  it("says who can receive a lead and why not", async () => {
    const l = await qualifiedLead(admin, `${RUN}-M`, `${RUN} Matching`);
    const found = await mine(l.id);
    expect(found.companies).toHaveLength(4);
    expect(found.companies.every((c) => c.problem === null)).toBe(true);
    expect(suggest(found)).toHaveLength(3);

    const odd = await subscribedCompany(`${RUN} Odd`, users);
    expect((await saveSettings(odd.client, { p_specialties: ["office"] })).error).toBeNull();
    expect(await problemOf(l.id, odd.id)).toBe("wrong_specialty");
    await subscribe(odd.id, { status: "past_due", past_due_since: "2020-01-01T00:00:00Z" });
    expect(await problemOf(l.id, odd.id)).toBe("subscription_paused");
    await unsubscribe(odd.id);
    expect(await problemOf(l.id, odd.id)).toBe("no_subscription");
    const fairfax = (await service.from("counties").select("id").eq("name", "Fairfax").single()).data!;
    const moved = await saveSettings(odd.client, { p_counties: [], p_waitlist: [fairfax.id] });
    expect(moved.error).toBeNull();
    expect(await problemOf(l.id, odd.id)).toBe("outside_service_area");
    // All or none: the good one is not kept when the other can't have it.
    expect(await assignAll(l.id, [companies[0].id, odd.id])).toBe("outside_service_area");
    expect(await holders(l.id)).toEqual([]);
  });

  it("assigns the suggested companies once, however often it is asked", async () => {
    const l = await qualifiedLead(admin, `${RUN}-O`, `${RUN} Once`);
    const seen = await leadVersion(l.id);
    const chosen = companies.slice(0, 3).map((c) => c.id);
    expect(await assignAll(l.id, chosen, seen)).toBe("assigned");
    expect(await assignAll(l.id, chosen)).toBe("assigned");
    expect(await holders(l.id)).toEqual(chosen.toSorted());
    const events = await service.from("assignment_events").select("kind").eq("lead_id", l.id);
    expect(events.data).toHaveLength(3);
    expect(await assignAll(l.id, [companies[3].id])).toBe("lead_full");
    expect(viewOf(await review(l.id))).toBeNull();
  });

  it("never goes past three when two assign at once", async () => {
    const l = await qualifiedLead(admin, `${RUN}-T`, `${RUN} Together`);
    const seen = await leadVersion(l.id);
    const answers = await Promise.all([
      assignAll(l.id, [companies[0].id, companies[1].id], seen),
      assignAll(l.id, [companies[2].id, companies[3].id], seen),
    ]);
    expect(answers.filter((a) => a === "assigned")).toHaveLength(1);
    expect(await holders(l.id)).toHaveLength(2);
  });

  it("refuses an old page and an unqualified lead", async () => {
    const l = await draft();
    expect(await assignAll(l.id, [companies[0].id])).toBe("lead_not_qualified");
    expect(await assignAll(l.id, [companies[0].id], "2020-01-01T00:00:00Z")).toBe("stale");
    expect((await review(l.id)).companies).toEqual([]);
  });
});

describe("who may use it", () => {
  it("is for signed-in admins only", async () => {
    const l = await draft();
    for (const client of [companies[0].client, anonClient()]) {
      const calls = [
        client.rpc("lead_review"),
        client.rpc("review_concern", { p_lead_id: l.id, p_kind: "county_changed", p_signature: "x", p_note: "x" }),
        client.rpc("approve_lead", { p_lead_id: l.id, p_version: "2026-01-01", p_checked: "2026-01-01" }),
        client.rpc("assign_companies", { p_lead_id: l.id, p_version: "2026-01-01", p_companies: [companies[0].id] }),
      ];
      for (const result of await Promise.all(calls)) expect(result.error?.code).toBe("42501");
      expect((await client.from("lead_concern_events").select("*")).data ?? []).toEqual([]);
    }
    expect((await review(l.id)).qualifiedAt).toBeNull();
  });
});
