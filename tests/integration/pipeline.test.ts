import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rowsFromFeatures, type Feature } from "@/lib/pipeline/county-service";
import { ownerSql } from "../helpers/database";
import { anonClient, cleanUp, createAdmin, loudounAuthority, retirePermits, serviceClient, signUpConfirmed } from "../helpers/supabase";

// Collection and run records against the real database. Every name is made up.
// Matching is switched on only by the browser test, which runs alone.
const service = serviceClient();
const RUN = `PIPE-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let customer: Awaited<ReturnType<typeof signUpConfirmed>>;
let authority: Awaited<ReturnType<typeof loudounAuthority>>;

const feature = (number: string, over: Partial<Feature> = {}): Feature => ({
  PermitNumber: `${RUN}-${number}`, PermitType: "Building (Commercial)", PermitStatus: "Issued",
  PermitWorkClass: "Tenant Fit-Up", ADDRESSLINE1: "100", ADDRESSLINE2: "PIPELINE", STREETTYPE: "DR",
  PREDIRECTION: "", POSTDIRECTION: "", UNITORSUITE: number, CITY: "STERLING",
  DESCRIPTION: "Dental office fit out", ISSUEDATE: Date.UTC(2026, 1, 20, 17), SQUAREFEET: 900, VALUE: 0, ...over,
});

const payload = (features: Feature[]) =>
  rowsFromFeatures(features, { id: authority.id, countyId: authority.county_id }).map(
    ({ row, permitNumber, kind, record, compare }) => ({ row, permit_number: permitNumber, kind, record, compare }),
  );

async function load(rows: object[], client = service) {
  return client.rpc("import_county_permits", {
    p_rows: rows as never,
    p_commit: true,
    p_file_name: `${RUN} collection`,
    p_file_sha256: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
    p_authority_id: authority.id,
    p_source_url: "https://records.example.com/layer",
  });
}
const outcomes = (data: unknown) => (data as { outcome: string }[]).map((r) => r.outcome);
const permit = async (number: string) =>
  (await service.from("permits").select("*, records:county_permit_records(*)").eq("permit_number", `${RUN}-${number}`).single()).data!;

beforeAll(async () => {
  admin = await createAdmin();
  customer = await signUpConfirmed({ full_name: "Cam Customer", company_name: `${RUN} Cleaning` });
  users.push(admin.userId, customer.userId);
  authority = await loudounAuthority();
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

describe("automatic collection", () => {
  it("adds new permits once, keeps the county's row and records the import", async () => {
    const rows = payload([feature("1"), feature("2")]);
    const first = await load(rows);
    expect(first.error).toBeNull();
    expect(outcomes(first.data)).toEqual(["imported", "imported"]);
    expect(outcomes((await load(rows)).data)).toEqual(["duplicate", "duplicate"]);

    const held = await permit("1");
    expect(held.records).toHaveLength(1);
    expect(held.records[0].record).toMatchObject({ _source: "Loudoun County GIS" });
    const log = await service.from("permit_imports").select("*").eq("file_name", `${RUN} collection`);
    expect(log.data).toHaveLength(2);
    expect(log.data![0]).toMatchObject({ format: "service", importer_email: "Automatic collection", imported_by: null });
  });

  it("flags a change from the county without changing the permit", async () => {
    const changed = await load(payload([feature("1", { DESCRIPTION: "Dental office fit out, revised" })]));
    expect(outcomes(changed.data)).toEqual(["changed"]);
    const held = await permit("1");
    expect(held.description).toBe("Dental office fit out");
    expect(held.records.filter((r) => r.needs_review)).toHaveLength(1);
  });

  it("takes a spreadsheet row for a collected permit without calling it a change", async () => {
    const [row] = payload([feature("2")]);
    const spreadsheet = {
      ...row,
      record: {
        "Permit Number": row.permit_number,
        "Permit Issue Date": "46073",
        Address: "100 PIPELINE DR Unit: 2\nSTERLING, VA 20166",
        "Permit Work Class": "Tenant Fit-Up",
        "Permit Description": "Dental office fit out",
        "Structure Type": "Office",
      },
    };
    const uploaded = await load([spreadsheet], admin.client);
    expect(outcomes(uploaded.data)).toEqual(["duplicate"]);
    // And the spreadsheet's row is kept: it has what the map service lacks.
    expect((await permit("2")).records).toHaveLength(2);
  });

  it("is refused to customers and visitors", async () => {
    for (const client of [customer.client, anonClient()]) {
      expect((await load(payload([feature("9")]), client)).error).not.toBeNull();
    }
  });
});

describe("runs", () => {
  it("can be started, recorded and finished only by the server key", async () => {
    for (const client of [admin.client, customer.client, anonClient()]) {
      expect((await client.rpc("pipeline_start", { p_trigger: "manual" })).error).not.toBeNull();
      expect((await client.rpc("auto_assign")).error).not.toBeNull();
    }
  });

  it("allows one run at a time, and forgets one that was interrupted", async () => {
    const start = () => service.rpc("pipeline_start", { p_trigger: "manual" });
    const first = (await start()).data as { result: string; runId: string };
    expect(first.result).toBe("started");
    expect((await start()).data).toEqual({ result: "busy" });
    ownerSql(`update public.pipeline_runs set started_at = now() - interval '3 hours' where id = '${first.runId}'`);
    const second = (await start()).data as { result: string; runId: string };
    expect(second.result).toBe("started");

    const step = await service.rpc("pipeline_step", {
      p_run_id: second.runId, p_stage: "collect", p_outcome: "ok", p_attempts: 1,
      p_counts: { imported: 1 }, p_detail: "", p_duration_ms: 10,
    });
    expect(step.error).toBeNull();
    for (const run of [first, second]) await service.rpc("pipeline_finish", { p_run_id: run.runId });
    expect((await admin.client.from("pipeline_steps").select("id").eq("run_id", second.runId)).data).toHaveLength(1);
    expect((await customer.client.from("pipeline_steps").select("id")).data).toEqual([]);
  });

  it("assigns nothing while automatic matching is off, which is how it starts", async () => {
    expect((await service.rpc("auto_assign")).data).toMatchObject({ enabled: false, assigned: 0 });
    expect((await customer.client.rpc("set_auto_matching", { p_enabled: true, p_reason: "x" })).error).not.toBeNull();
  });
});
