import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Listing } from "@/lib/enrichment/grade";
import { runResearch } from "@/lib/enrichment/pipeline";
import { loadFindings } from "@/lib/enrichment/report";
import { ownerSql, sqlText } from "../helpers/database";
import { subscribedCompany } from "../helpers/sent-lead";
import { anonClient, cleanUp, createAdmin, loudounAuthority, retirePermits, serviceClient } from "../helpers/supabase";

// Automated research against the real database. Every name is made up. Only this
// file loads the "overture" source; the access tests use the other one.
const service = serviceClient();
const RUN = `ENR-${Date.now()}`;
const HOUSE = 10_000 + (Date.now() % 80_000);
const TODAY = new Date().toISOString().slice(0, 10);
// Marked "do not contact" below, for good: it must be a number no other test uses.
const REFUSED = `703-557-${String(Date.now() % 10_000).padStart(4, "0")}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let customer: Awaited<ReturnType<typeof subscribedCompany>>;
let corroborated: string;
let unnamed: string;

const listing = (name: string, suite: number, over: Partial<Listing> = {}) => ({
  recordId: `${RUN}-${suite}-${name}`,
  origin: "meta",
  license: "CDLA-Permissive-2.0",
  name,
  street: `${HOUSE} Invented Way Suite ${suite}`,
  city: "Ashburn",
  zip: "20147",
  category: "health_care/outpatient_care_facility/dental_clinic",
  served: "medical",
  phone: REFUSED,
  website: "https://quibble.example",
  email: "",
  updatedOn: "2026-01-01",
  ...over,
});
const LISTINGS = [listing("Quibble Dental", 100), listing("Marlow Family Dentistry", 200, { phone: "703-555-0143" })];

const load = (rows: object[], { raw = rows.length, force = true, client = service } = {}) =>
  client.rpc("load_source_snapshot", {
    p_provider: "overture",
    p_release: "test",
    p_license: "test",
    p_checksum: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
    p_raw_count: raw,
    p_rows: rows as never,
    p_force: force,
  });

async function permit(suffix: string, suite: number, description: string) {
  const authority = await loudounAuthority();
  const { data, error } = await service
    .from("permits")
    .insert({
      permit_number: `${RUN}-${suffix}`,
      issuing_authority_id: authority.id,
      address: `${HOUSE} Invented Way Unit: ${suite}`,
      city: "Ashburn",
      county_id: authority.county_id,
      project_type: "tenant_improvement",
      issue_date: "2026-02-24",
      description,
      source_url: "https://records.example.com/1",
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

const candidates = async (permitId: string) =>
  (await service.from("business_candidates").select("*, business:businesses(name)").eq("permit_id", permitId)).data!;
const finding = async (permitId: string) =>
  (await service.from("research_findings").select("*").eq("permit_id", permitId).single()).data!;

beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
  customer = await subscribedCompany(`${RUN} Cleaning`, users);
  corroborated = await permit("A", 100, "Dental office fit-up for Quibble Dental.");
  unnamed = await permit("B", 200, "Dental office tenant fit-up.");
  const loaded = await load(LISTINGS);
  if (loaded.error) throw loaded.error;
  await runResearch(admin.client, { today: TODAY });
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

describe("a research run", () => {
  it("grades each permit and proposes, but never confirms, the business", async () => {
    expect(await finding(corroborated)).toMatchObject({ grade: "A", served: "medical", business_name: "Quibble Dental", failed: false });
    expect(await finding(unnamed)).toMatchObject({ grade: "B", business_name: "Marlow Family Dentistry" });
    const [proposed] = await candidates(corroborated);
    expect(proposed).toMatchObject({ status: "proposed", role: "unknown", decided_at: null, business: { name: "Quibble Dental" } });
    const evidence = await service.from("candidate_evidence").select("*").eq("candidate_id", proposed.id);
    expect(evidence.data).toEqual([expect.objectContaining({ kind: "other_public_source", names_address: true, names_unit: true })]);
    expect(evidence.data![0].statement).not.toContain(REFUSED);
    const history = await service.from("identity_events").select("actor_email, actor_id").eq("candidate_id", proposed.id);
    expect(history.data!.every((e) => e.actor_email === "Automated research" && e.actor_id === null)).toBe(true);
  });

  it("verifies no contact, records no verification and creates no lead", async () => {
    const [proposed] = await candidates(corroborated);
    const [contacts, checks, leads] = await Promise.all([
      service.from("business_contacts").select("id").eq("business_id", proposed.business_id),
      service.from("verification_records").select("id").in("permit_id", [corroborated, unnamed]),
      service.from("lead_permits").select("lead_id").in("permit_id", [corroborated, unnamed]),
    ]);
    expect([contacts.data, checks.data, leads.data]).toEqual([[], [], []]);
  });

  it("writes nothing and proposes nothing the second time", async () => {
    const before = await finding(corroborated);
    expect((await load(LISTINGS)).data).toMatchObject({ status: "unchanged" });
    await runResearch(service, { today: TODAY });
    expect((await finding(corroborated)).checked_at).toBe(before.checked_at);
    expect(await candidates(corroborated)).toHaveLength(1);
  });

  it("looks again at a finding older than 90 days without proposing twice", async () => {
    ownerSql(`update public.research_findings set checked_at = now() - interval '91 days' where permit_id = ${sqlText(corroborated)}`);
    const [shown] = await loadFindings(admin.client, new Date(), corroborated);
    expect(shown.stale).toBe(true);
    await runResearch(admin.client, { today: TODAY });
    expect((await loadFindings(admin.client, new Date(), corroborated))[0].stale).toBe(false);
    expect(await candidates(corroborated)).toHaveLength(1);
  });

  it("leaves a rejected business rejected when the listing changes", async () => {
    const [proposed] = await candidates(unnamed);
    const rejected = await admin.client.rpc("decide_business_candidate", {
      p_candidate_id: proposed.id, p_version: proposed.updated_at, p_status: "rejected", p_role: "unknown", p_note: "Moved out.",
    });
    expect(rejected.data).toBe("saved");
    await load([LISTINGS[0], { ...LISTINGS[1], website: "https://marlow.example" }]);
    await runResearch(admin.client, { today: TODAY });
    expect((await candidates(unnamed)).map((c) => c.status)).toEqual(["rejected"]);
    expect((await loadFindings(admin.client, new Date(), unnamed))[0].view).toBe("conflicts");
  });

  it("records a permit it could not save as failed, and tries it again", async () => {
    const id = await permit("C", 300, "Fit-up.");
    const bad = await service.rpc("save_research_findings", {
      p_rules: "test", p_counts: {}, p_errors: [],
      p_findings: [{ permitId: id, inputHash: "x", grade: "A", proposal: { name: "Forged", website: "", evidence: [{ kind: "phone_call" }] } }],
    });
    expect(bad.data).toMatchObject({ failed: 1, proposed: 0 });
    expect(await finding(id)).toMatchObject({ failed: true, grade: null });
    expect(await candidates(id)).toEqual([]);
    await runResearch(admin.client, { today: TODAY });
    expect(await finding(id)).toMatchObject({ failed: false, grade: "D" });
  });

  it("drops a number the moment it is erased or marked do not contact", async () => {
    ownerSql(`insert into private.removed_contacts (hash, reason) values (private.removed_hash('phone', ${sqlText(REFUSED)}), 'do_not_contact')`);
    const kept = await service.from("source_listings").select("phone").eq("record_id", LISTINGS[0].recordId).single();
    expect(kept.data!.phone).toBe("");
    expect(JSON.stringify((await finding(corroborated)).matches)).not.toContain(REFUSED);
    // Loading it again doesn't bring it back.
    await load([...LISTINGS, listing("Third Example", 900)]);
    const again = await service.from("source_listings").select("phone").eq("record_id", LISTINGS[0].recordId).single();
    expect(again.data!.phone).toBe("");
  });
});

describe("loading a source", () => {
  it("refuses one that has shrunk sharply, keeping the listings held", async () => {
    await load(LISTINGS, { raw: 1000 });
    const short = await load([LISTINGS[0]], { raw: 10, force: false });
    expect(short.data).toMatchObject({ status: "shrunk", was: 1000, now: 10 });
    const held = await service.from("source_listings").select("id").eq("provider", "overture");
    expect(held.data).toHaveLength(2);
  });

  it("changes nothing when one row is bad", async () => {
    const before = await service.from("source_snapshots").select("id").eq("provider", "overture");
    const failed = await load([LISTINGS[0], { ...LISTINGS[1], website: "not a link" }]);
    expect(failed.error?.code).toBe("23514");
    expect((await service.from("source_snapshots").select("id").eq("provider", "overture")).data).toEqual(before.data);
  });
});

describe("access", () => {
  it.each([
    ["a customer", () => customer.client],
    ["a signed-out visitor", () => anonClient()],
  ])("%s cannot load sources or save research", async (_, client) => {
    expect((await load(LISTINGS, { client: client() as typeof service })).error?.code).toBe("42501");
    const saved = await client().rpc("save_research_findings", { p_rules: "x", p_findings: [], p_counts: {}, p_errors: [] });
    expect(saved.error?.code).toBe("42501");
  });

  it("not even the server key writes the tables directly", async () => {
    const written = await service.from("research_findings").delete().eq("permit_id", corroborated);
    expect(written.error?.code).toBe("42501");
  });
});
