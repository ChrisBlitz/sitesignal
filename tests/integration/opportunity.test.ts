import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readCountyReport } from "@/lib/permits/county";
import { loadOpportunities } from "@/lib/permits/opportunity";
import { qualifiedLead, sendReport, subscribedCompany } from "../helpers/sent-lead";
import { cleanUp, createAdmin, loudounAuthority, retirePermits, serviceClient } from "../helpers/supabase";
import { countyReport, countyRow } from "../helpers/xlsx";

// Classification against the real database, with made-up rows.
const service = serviceClient();
const RUN = `OPP-${Date.now()}`;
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

async function upload(...rows: ReturnType<typeof countyRow>[]) {
  const file = countyReport(...rows);
  const authority = await loudounAuthority();
  const source = "https://records.example.com/report";
  const read = await readCountyReport(file, { id: authority.id, countyId: authority.county_id }, source);
  if (!read.ok) throw new Error(read.error);
  const { error } = await admin.client.rpc("import_county_permits", {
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
  if (error) throw error;
}

const mine = async () =>
  (await loadOpportunities(admin.client)).filter((row) => row.permit_number.startsWith(RUN));
const one = async (suffix: string) => (await mine()).find((r) => r.permit_number === `${RUN}-${suffix}`)!;

/** This run's records, in every table classification could touch if it wrote anything. */
const stored = async () => {
  const { data: permits } = await service.from("permits").select("*").like("permit_number", `${RUN}%`).order("id");
  const permitIds = permits!.map((p) => p.id);
  const rows = await Promise.all([
    service.from("county_permit_records").select("*").in("permit_id", permitIds).order("id"),
    service.from("leads").select("*").eq("id", delivered.id),
    service.from("lead_assignments").select("*").eq("lead_id", delivered.id),
    service.from("report_sends").select("*").eq("company_id", customer.id),
  ]);
  return [permits, ...rows.map((r) => r.data)];
};

describe("classifying held permits", () => {
  it("uses the county row's fields, and reads the same on every run", async () => {
    await upload(
      countyRow(`${RUN}-DENTAL`, { "Permit Description": "New dental office" }),
      countyRow(`${RUN}-ROOF`, { "Permit Work Class": "Alteration", "Permit Description": "Re-roofing" }),
    );
    const first = await mine();
    expect((await one("DENTAL")).opportunity).toMatchObject({ class: "relevant", score: 100 });
    expect((await one("ROOF")).opportunity).toMatchObject({ class: "excluded", score: null });
    expect(await mine()).toEqual(first);
  });

  it("flags a changed county row without acting on it", async () => {
    await upload(
      countyRow(`${RUN}-DENTAL`, { "Permit Description": "New dental office", "Permit Square Feet": 90000 }),
    );
    expect((await one("DENTAL")).opportunity).toMatchObject({ score: 100, countyChanged: true });
  });

  it("writes nothing, and leaves a delivered lead as it was", async () => {
    const before = await stored();
    const received = (await customer.client.rpc("my_leads")).data;
    expect((await one("SENT")).businessName).toBe(`${RUN} Practice`);
    await mine();
    expect(await stored()).toEqual(before);
    expect((await customer.client.rpc("my_leads")).data).toEqual(received);
    expect(received).toHaveLength(1);
  });

  it("gives a customer nothing", async () => {
    expect(await loadOpportunities(customer.client)).toEqual([]);
  });
});
