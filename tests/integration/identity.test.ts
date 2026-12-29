import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadIdentityReview, loadPermitIdentity } from "@/lib/identity/load";
import { readCountyReport } from "@/lib/permits/county";
import { ownerUpdate, ownerDelete } from "../helpers/database";
import { qualifiedLead, sendReport, subscribedCompany } from "../helpers/sent-lead";
import {
  anonClient,
  cleanUp,
  completeDraft,
  createAdmin,
  loudounAuthority,
  retirePermits,
  serviceClient,
} from "../helpers/supabase";
import { countyReport, countyRow } from "../helpers/xlsx";

// Business identification against the real database. Every name is made up.
const service = serviceClient();
const RUN = `IDN-${Date.now()}`;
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

async function candidate(permitId: string, name: string, businessId: string | null = null) {
  const { data, error } = await admin.client.rpc("add_business_candidate", {
    p_permit_id: permitId,
    p_business_id: businessId as string,
    p_values: { name, role: "unknown" },
  });
  if (error) throw error;
  return data as { status: string; candidateId?: string };
}

const read = async (id: string) =>
  (await service.from("business_candidates").select("*").eq("id", id).single()).data!;
const business = async (candidateId: string) => (await read(candidateId)).business_id;

const evidence = (id: string, over: Record<string, unknown> = {}) =>
  admin.client.rpc("add_identity_evidence", {
    p_candidate_id: id,
    p_values: {
      kind: "business_website",
      sourceUrl: "https://business.example.com",
      statement: "Lists the address",
      namesAddress: true,
      observedOn: "2026-02-25",
      ...over,
    },
  });

async function decide(id: string, status = "confirmed", role = "occupant", note = "", version?: string) {
  return admin.client.rpc("decide_business_candidate", {
    p_candidate_id: id,
    p_version: version ?? (await read(id)).updated_at,
    p_status: status,
    p_role: role,
    p_note: note,
  });
}

/** What identification must never touch. */
const untouched = async () => {
  const rows = await Promise.all([
    service.from("leads").select("*").eq("id", delivered.id),
    service.from("lead_permits").select("*").eq("lead_id", delivered.id),
    service.from("lead_contacts").select("*").eq("lead_id", delivered.id).order("value"),
    service.from("lead_assignments").select("*").eq("lead_id", delivered.id),
    service.from("report_sends").select("*").eq("company_id", customer.id),
    service.from("report_send_items").select("*").eq("lead_id", delivered.id),
    service.from("billing_periods").select("*").eq("company_id", customer.id),
  ]);
  return rows.map((r) => r.data);
};

describe("confirming who is at an address", () => {
  it("refuses an occupant on the permit's own words, or without the unit", async () => {
    const id = (await candidate(await permit("UNIT", `${RUN} 5 Larkspur Way Suite 7`), `${RUN} Quill`)).candidateId!;
    expect((await decide(id)).data).toBe("unsupported");
    await evidence(id, { kind: "permit_record", sourceUrl: "", namesUnit: true });
    expect((await decide(id)).data).toBe("unsupported");
    await evidence(id);
    expect((await decide(id)).data).toBe("unsupported");
    await evidence(id, { namesUnit: true });
    expect((await decide(id)).data).toBe("saved");
    expect(await read(id)).toMatchObject({ status: "confirmed", role: "occupant", decided_by: admin.userId });
  });

  it("accepts two kinds of source that name the street address", async () => {
    const id = (await candidate(await permit("TWO", `${RUN} 6 Larkspur Way Suite 8`), `${RUN} Pair`)).candidateId!;
    await evidence(id);
    await evidence(id, { kind: "phone_call", sourceUrl: "" });
    expect((await decide(id)).data).toBe("saved");
  });

  it("lets another role be recorded without outside evidence", async () => {
    const id = (await candidate(await permit("ROLE", `${RUN} 7 Larkspur Way`), `${RUN} Builders`)).candidateId!;
    expect((await decide(id, "confirmed", "applicant_contractor")).data).toBe("saved");
  });

  it("refuses a stale decision, a rejection without a reason, and a future date", async () => {
    const id = (await candidate(await permit("STALE", `${RUN} 8 Larkspur Way`), `${RUN} Stale`)).candidateId!;
    const seen = (await read(id)).updated_at;
    await evidence(id);
    expect((await decide(id, "rejected", "unknown", "No", seen)).data).toBe("stale");
    expect((await decide(id, "rejected", "unknown", "  ")).error?.code).toBe("23514");
    expect((await evidence(id, { observedOn: "2099-01-01" })).error?.code).toBe("23514");
    expect((await decide(id, "rejected", "unknown", "Moved out")).data).toBe("saved");
  });

  it("lists a business once per permit, and refuses a removed permit", async () => {
    const permitId = await permit("GONE", `${RUN} 9 Larkspur Way`);
    const id = (await candidate(permitId, `${RUN} Gone`)).candidateId!;
    expect((await candidate(permitId, "", await business(id))).status).toBe("exists");
    await service.from("permits").update({ removed_at: new Date().toISOString() }).eq("id", permitId);
    expect((await candidate(permitId, `${RUN} Other`)).status).toBe("removed");
    expect((await evidence(id)).data).toBe("removed");
    expect((await decide(id)).data).toBe("removed");
  });

  it("asks for a fresh check when the address is corrected", async () => {
    const permitId = await permit("MOVE", `${RUN} 10 Larkspur Way`);
    const id = (await candidate(permitId, `${RUN} Mover`)).candidateId!;
    await evidence(id);
    expect((await decide(id)).data).toBe("saved");
    await service.from("permits").update({ address: `${RUN} 11 Larkspur Way` }).eq("id", permitId);
    expect((await read(id)).status).toBe("needs_research");
    // What was checked was the old address.
    expect((await decide(id)).data).toBe("unsupported");
  });

  it("creates no lead and changes nothing already delivered", async () => {
    const before = await untouched();
    const permitId = await permit("QUIET", `${RUN} 12 Larkspur Way`);
    const id = (await candidate(permitId, `${RUN} Practice`)).candidateId!;
    await evidence(id);
    expect((await decide(id)).data).toBe("saved");
    expect((await service.from("lead_permits").select("*").eq("permit_id", permitId)).data).toEqual([]);
    expect((await service.from("permits").select("research_status").eq("id", permitId).single()).data).toEqual({
      research_status: "new",
    });
    expect(await untouched()).toEqual(before);
  });
});

describe("one business under two records", () => {
  it("merges and unmerges without moving a permit or a lead", async () => {
    const shared = `${RUN} 20 Larkspur Way`;
    const first = await permit("M1", shared);
    const second = await permit("M2", shared);
    for (const [permitId, name] of [
      [first, `${RUN} Alias One`],
      [second, `${RUN} Alias Two`],
    ]) {
      const saved = await admin.client.rpc("save_research", {
        p_permit_id: permitId,
        p_version: null as never,
        p_values: completeDraft(name),
      });
      if (saved.error) throw saved.error;
    }
    const a = (await candidate(first, `${RUN} Alias One`)).candidateId!;
    const b = (await candidate(second, `${RUN} Alias Two`)).candidateId!;
    const [one, two] = [await business(a), await business(b)];
    const rows = async () =>
      Promise.all([
        service.from("business_candidates").select("*").in("id", [a, b]).order("id"),
        service.from("lead_permits").select("*").in("permit_id", [first, second]).order("permit_id"),
        service.from("leads").select("*").in("main_permit_id", [first, second]).order("id"),
        service.from("permits").select("*").in("id", [first, second]).order("id"),
      ]).then((all) => all.map((r) => r.data));
    const before = await rows();
    const delivery = await untouched();
    const overlaps = async () =>
      (await loadIdentityReview(admin.client)).overlaps.filter((o) => o.first_name.startsWith(RUN));
    expect(await overlaps()).toEqual([]);

    const merge = (from: string, into: string) =>
      admin.client.rpc("merge_businesses", { p_from: from, p_into: into });
    expect((await merge(two, one)).data).toBe("saved");
    expect(await rows()).toEqual(before);
    // Two leads at one location are now visible as one business.
    expect(await overlaps()).toHaveLength(1);
    const panel = await loadPermitIdentity(admin.client, { id: first, description: "" }, null);
    expect(panel.candidates[0].lead).not.toBeNull();

    const third = (await candidate(await permit("M3", `${RUN} 21 Larkspur Way`), `${RUN} Third`)).candidateId!;
    expect((await merge(one, await business(third))).data).toBe("has_members");
    expect((await merge(two, one)).data).toBe("stale");
    expect((await candidate(first, "", two)).status).toBe("stale");

    expect((await admin.client.rpc("unmerge_business", { p_id: two })).data).toBe("saved");
    expect(await rows()).toEqual(before);
    expect(await overlaps()).toEqual([]);
    expect(await untouched()).toEqual(delivery);
    const history = await service.from("identity_events").select("kind, actor_id").eq("business_id", two).order("id");
    expect(history.data!.map((e) => e.kind)).toEqual(["business_added", "candidate_added", "merged", "unmerged"]);
    expect(history.data!.every((e) => e.actor_id === admin.userId)).toBe(true);
  });

  it("stops suggesting two records once they are marked different", async () => {
    const a = (await candidate(await permit("D1", `${RUN} 30 Larkspur Way`), `${RUN} Twin`)).candidateId!;
    const b = (await candidate(await permit("D2", `${RUN} 31 Larkspur Way`), `${RUN} Twin`)).candidateId!;
    const [one, two] = [await business(a), await business(b)];
    const pair = async () =>
      (await loadIdentityReview(admin.client)).pairs.filter((p) => [p.first.id, p.second.id].includes(one));
    expect(await pair()).toMatchObject([{ strength: "possible" }]);
    await admin.client.rpc("mark_businesses_different", { p_a: one, p_b: two });
    expect(await pair()).toEqual([]);
  });
});

describe("what is suggested", () => {
  it("offers the county's applicant company, never as the occupant", async () => {
    const file = countyReport(
      countyRow(`${RUN}-COUNTY`, { "Contact Company Name": `${RUN} Construction LLC` }),
    );
    const authority = await loudounAuthority();
    const source = "https://records.example.com/report";
    const parsed = await readCountyReport(file, { id: authority.id, countyId: authority.county_id }, source);
    if (!parsed.ok) throw new Error(parsed.error);
    const { error } = await admin.client.rpc("import_county_permits", {
      p_rows: parsed.rows.map(({ row, permitNumber, kind, record, compare }) => ({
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
    if (error) throw error;
    const { data } = await service.from("permits").select("id, description").eq("permit_number", `${RUN}-COUNTY`).single();
    const panel = await loadPermitIdentity(admin.client, data!, null);
    expect(panel.suggestions.find((s) => s.name === `${RUN} Construction LLC`)).toMatchObject({
      role: "applicant_contractor",
    });
    expect(panel.suggestions.some((s) => s.role === "occupant")).toBe(false);
    expect(panel.candidates).toEqual([]);
  });
});

describe("who may see and change it", () => {
  it("is closed to customers and visitors", async () => {
    const permitId = await permit("LOCK", `${RUN} 40 Larkspur Way`);
    const id = (await candidate(permitId, `${RUN} Locked`)).candidateId!;
    for (const client of [customer.client, anonClient()]) {
      const calls = [
        client.rpc("identity_context", { p_permit_id: permitId }),
        client.rpc("identity_lead_overlaps"),
        client.rpc("identity_shared_locations"),
        client.rpc("add_business_candidate", { p_permit_id: permitId, p_business_id: null as never, p_values: { name: "x" } }),
        client.rpc("add_identity_evidence", { p_candidate_id: id, p_values: {} }),
        client.rpc("decide_business_candidate", { p_candidate_id: id, p_version: new Date().toISOString(), p_status: "confirmed", p_role: "occupant", p_note: "" }),
        client.rpc("merge_businesses", { p_from: id, p_into: id }),
        client.rpc("unmerge_business", { p_id: id }),
      ];
      for (const result of await Promise.all(calls)) expect(result.error?.code).toBe("42501");
    }
    expect((await customer.client.from("business_candidates").select("*")).data).toEqual([]);
  });

  it("keeps evidence and history as written, and takes no writes from the server key", async () => {
    const id = (await candidate(await permit("KEEP", `${RUN} 41 Larkspur Way`), `${RUN} Kept`)).candidateId!;
    await evidence(id);
    expect(ownerUpdate("candidate_evidence", { statement: "Changed" }, { candidate_id: id }).error).not.toBeNull();
    expect(ownerDelete("candidate_evidence", { candidate_id: id }).error).not.toBeNull();
    expect(ownerUpdate("identity_events", { note: "Changed" }, { candidate_id: id }).error).not.toBeNull();
    expect(ownerDelete("identity_events", { candidate_id: id }).error).not.toBeNull();
    expect((await service.from("businesses").insert({ name: "Planted" })).error?.code).toBe("42501");
    expect((await service.from("business_candidates").update({ status: "confirmed" }).eq("id", id)).error?.code).toBe("42501");
  });
});
