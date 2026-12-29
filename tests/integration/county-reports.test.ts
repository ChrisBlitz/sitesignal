import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readCountyReport } from "@/lib/permits/county";
import { cleanUp, createAdmin, loudounAuthority, retirePermits, serviceClient, signUpConfirmed } from "../helpers/supabase";
import { countyReport, countyRow } from "../helpers/xlsx";

// Made-up county rows, run through the real reader and the real database.
const service = serviceClient();
const RUN = `CTY-${Date.now()}`;
const SOURCE = "https://records.example.com/report";
const created: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let customer: Awaited<ReturnType<typeof signUpConfirmed>>;
let authority: { id: string; county_id: string };

beforeAll(async () => {
  authority = await loudounAuthority();
  admin = await createAdmin();
  customer = await signUpConfirmed({ full_name: "Casey", company_name: `${RUN} Cleaning` });
  created.push(admin.userId, customer.userId);
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(created);
});

let next = 0;
const number = () => `${RUN}-${next++}`;
type Row = ReturnType<typeof countyRow>;

/** The reply is one JSON value, one entry a row. */
type Reply = { row_number: number; outcome: string; differences: Record<string, unknown> | null };
const replyRows = (data: unknown) => data as Reply[];

/** As the server action does it: read the file, then hand every row to the database. */
async function upload(file: Buffer, commit = true, name = `${number()}.xlsx`, client = admin.client) {
  const read = await readCountyReport(file, { id: authority.id, countyId: authority.county_id }, SOURCE);
  if (!read.ok) throw new Error(read.error);
  const { data, error } = await client.rpc("import_county_permits", {
    p_rows: read.rows.map(({ row, permitNumber, kind, record, compare }) => ({
      row,
      permit_number: permitNumber,
      kind,
      record,
      compare,
    })),
    p_commit: commit,
    p_file_name: name,
    p_file_sha256: createHash("sha256").update(file).digest("hex"),
    p_authority_id: authority.id,
    p_source_url: SOURCE,
  });
  if (error) throw error;
  return replyRows(data).sort((a, b) => a.row_number - b.row_number);
}
const outcomes = async (...args: Parameters<typeof upload>) => (await upload(...args)).map((r) => r.outcome);
const report = (...rows: Row[]) => countyReport(...rows);

const permitsNumbered = async (permitNumber: string) =>
  (await service.from("permits").select("*").eq("permit_number", permitNumber)).data!;
const onlyPermit = async (permitNumber: string) => {
  const found = await permitsNumbered(permitNumber);
  expect(found).toHaveLength(1);
  return found[0];
};
const records = async (permitId: string) =>
  (await service.from("county_permit_records").select("*").eq("permit_id", permitId).order("seq")).data!;
const addManually = async (permitNumber: string, extra: object = {}) => {
  const { data, error } = await admin.client
    .from("permits")
    .insert({
      permit_number: permitNumber,
      issuing_authority_id: authority.id,
      address: "18 Belfry Commons Unit: 101",
      city: "Ashburn",
      county_id: authority.county_id,
      project_type: "tenant_improvement",
      issue_date: "2026-01-06",
      applicant: "Invented Builders LLC, Pat Example",
      description: "Automated test record.",
      source_url: "https://records.example.com/typed",
      ...extra,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
};

describe("importing a county report", () => {
  it("previews without saving, then imports with the original row and its file", async () => {
    const id = number();
    const file = report(countyRow(id, { "Permit Work Class": "Occupancy Only" }));
    expect(await outcomes(file, false, "first.xlsx")).toEqual(["ready"]);
    expect(await permitsNumbered(id)).toEqual([]);

    expect(await outcomes(file, true, `${RUN}-first.xlsx`)).toEqual(["imported"]);
    const permit = await onlyPermit(id);
    expect(permit).toMatchObject({ project_type: "occupancy_only", research_status: "new", source_url: SOURCE });
    const [record] = await records(permit.id);
    expect(record).toMatchObject({ file_name: `${RUN}-first.xlsx`, sheet_row: 2, needs_review: false });
    expect(record.import_id).toBe(permit.import_id);
    expect(record.record).toMatchObject({ "Permit Number": id, "Parcel Number": "000000000001" });
    const imported = await service.from("permit_imports").select("*").eq("id", record.import_id).single();
    expect(imported.data).toMatchObject({ format: "county", imported_count: 1, source_url: SOURCE });
  });

  it("changes nothing when the same file is uploaded again", async () => {
    const id = number();
    const file = report(countyRow(id));
    await upload(file);
    expect(await outcomes(file)).toEqual(["duplicate"]);
    expect(await outcomes(file)).toEqual(["duplicate"]);
    const permit = await onlyPermit(id);
    expect(await records(permit.id)).toHaveLength(1);
  });

  it("takes an overlapping report's new rows only", async () => {
    const [a, b] = [number(), number()];
    await upload(report(countyRow(a)));
    expect(await outcomes(report(countyRow(a), countyRow(b)))).toEqual(["duplicate", "imported"]);
    expect(await records((await onlyPermit(a)).id)).toHaveLength(1);
  });

  it("flags a changed row once, and leaves the permit as it was", async () => {
    const id = number();
    const first = report(countyRow(id));
    await upload(first);
    const before = await onlyPermit(id);
    const changed = report(countyRow(id, { "Permit Description": "Now a dental office.", "Permit Status": "Finaled" }));

    const [preview] = await upload(changed, false);
    expect(preview.outcome).toBe("changed");
    expect(await records(before.id)).toHaveLength(1);

    const [done] = await upload(changed);
    expect(done.differences).toEqual({
      "Permit Description": { from: "Automated test record.", to: "Now a dental office." },
      "Permit Status": { from: "Issued", to: "Finaled" },
    });
    expect(await onlyPermit(id)).toEqual(before);
    expect(await outcomes(changed)).toEqual(["awaiting_review"]);
    // The older file raises nothing either: it was compared when it came in.
    expect(await outcomes(first)).toEqual(["awaiting_review"]);
    const kept = await records(before.id);
    expect(kept.map((r) => r.needs_review)).toEqual([false, true]);
    expect((kept[1].record as Record<string, string>)["Permit Status"]).toBe("Finaled");

    // A later, different file that goes back to the old wording is a change too.
    expect(await outcomes(report(countyRow(id), countyRow(number())))).toEqual(["changed", "imported"]);
  });

  it("flags a change that moves a held permit out of what is imported", async () => {
    const id = number();
    await upload(report(countyRow(id)));
    const [done] = await upload(report(countyRow(id, { "Permit Status": "Void" })));
    expect(done.outcome).toBe("changed");
  });

  it("ignores spacing", async () => {
    const id = number();
    await upload(report(countyRow(id)));
    expect(await outcomes(report(countyRow(id, { "Permit Description": "Automated  test record. " })))).toEqual([
      "duplicate",
    ]);
  });

  it("keeps a hand typed permit, and flags only what really differs", async () => {
    const [same, different] = [number(), number()];
    const sameId = await addManually(same);
    const differentId = await addManually(different, { city: "Leesburg" });
    const before = await onlyPermit(different);

    const done = await upload(report(countyRow(same), countyRow(different)));
    expect(done.map((r) => r.outcome)).toEqual(["duplicate", "changed"]);
    expect(done[1].differences).toEqual({ City: { from: "Leesburg", to: "Ashburn" } });
    expect(await onlyPermit(different)).toEqual(before);
    expect(await records(sameId)).toMatchObject([{ needs_review: false }]);
    expect(await records(differentId)).toMatchObject([{ needs_review: true }]);
  });

  it("does not bring back a removed permit, from the same file or a new one", async () => {
    const id = number();
    const file = report(countyRow(id));
    await upload(file);
    const permit = await onlyPermit(id);
    const removed = await admin.client.rpc("remove_imported_permits", {
      p_reason: "Not an office.",
      p_permit_id: permit.id,
    });
    expect(removed.data).toBe(1);
    expect(await outcomes(file)).toEqual(["previously_removed"]);
    expect(await outcomes(report(countyRow(id, { "Permit Status": "Finaled" })))).toEqual(["previously_removed"]);
    expect(await permitsNumbered(id)).toHaveLength(1);
    // The county's original row is still there to look at.
    expect(await records(permit.id)).toHaveLength(1);
  });

  it("saves the good rows when one is refused or malformed", async () => {
    const [good, bad, malformed] = [number(), number(), number()];
    const rows = [good, bad].map((id, index) => ({
      row: index + 2,
      permit_number: id,
      kind: "import",
      record: { "Permit Number": id },
      compare: {
        address: "1 Test Way",
        city: "Ashburn",
        // The database itself refuses this one, after the app's checks.
        project_type: id === bad ? "demolition" : "change_of_use",
        issue_date: "2026-01-05",
        applicant: "",
        description: "Automated test record.",
      },
    }));
    const { data, error } = await admin.client.rpc("import_county_permits", {
      p_rows: [...rows, { row: 4, permit_number: malformed, kind: "invalid", record: {}, compare: {} }],
      p_commit: true,
      p_file_name: `${RUN}-partial.xlsx`,
      p_file_sha256: createHash("sha256").update(`${RUN}-partial`).digest("hex"),
      p_authority_id: authority.id,
      p_source_url: SOURCE,
    });
    expect(error).toBeNull();
    expect(replyRows(data).sort((a, b) => a.row_number - b.row_number).map((r) => r.outcome)).toEqual([
      "imported",
      "failed",
      "invalid",
    ]);
    expect(await permitsNumbered(bad)).toEqual([]);
    const record = await service.from("permit_imports").select("*").eq("file_name", `${RUN}-partial.xlsx`).single();
    expect(record.data).toMatchObject({ imported_count: 1, failed_count: 1, invalid_count: 1 });
  });

  it("counts left out rows without saving them", async () => {
    const id = number();
    expect(await outcomes(report(countyRow(id, { "Permit Type": "Building (Residential)" })))).toEqual(["left_out"]);
    expect(await permitsNumbered(id)).toEqual([]);
  });
});

describe("county records and review", () => {
  it("lets an admin close a change once, and nobody rewrite a record", async () => {
    const id = number();
    await upload(report(countyRow(id)));
    await upload(report(countyRow(id, { "Permit Status": "Finaled" })));
    const permit = await onlyPermit(id);
    const [first, change] = await records(permit.id);

    expect((await admin.client.rpc("review_county_change", { p_id: change.id })).data).toBe(true);
    expect((await admin.client.rpc("review_county_change", { p_id: change.id })).data).toBe(false);
    expect((await admin.client.rpc("review_county_change", { p_id: first.id })).data).toBe(false);
    const [, reviewed] = await records(permit.id);
    expect(reviewed).toMatchObject({ reviewed_by: admin.userId });
    expect(reviewed.reviewed_at).not.toBeNull();
    expect(reviewed.record).toEqual(change.record);

    for (const client of [admin.client, service]) {
      const update = await client.from("county_permit_records").update({ record: {} }).eq("id", first.id);
      expect(update.error?.code).toBe("42501");
      const remove = await client.from("county_permit_records").delete().eq("id", first.id);
      expect(remove.error?.code).toBe("42501");
    }
    expect(await records(permit.id)).toHaveLength(2);
  });

  it("is closed to customers", async () => {
    const id = number();
    await upload(report(countyRow(id)));
    await expect(upload(report(countyRow(number())), true, "x.xlsx", customer.client)).rejects.toMatchObject({
      code: "42501",
    });
    const [record] = await records((await onlyPermit(id)).id);
    expect((await customer.client.from("county_permit_records").select("id")).data).toEqual([]);
    expect((await customer.client.rpc("review_county_change", { p_id: record.id })).error?.code).toBe("42501");
  });
});

describe("a month longer than the API's row limit", () => {
  it("still says what happened to every row", async () => {
    const rows = Array.from({ length: 1100 }, (_, i) => ({
      row: i + 2,
      permit_number: `${RUN}-LONG-${i}`,
      kind: "left_out",
      record: {},
      compare: {},
    }));
    const { data, error } = await admin.client.rpc("import_county_permits", {
      p_rows: rows,
      p_commit: false,
      p_file_name: `${RUN}-long.xlsx`,
      p_file_sha256: createHash("sha256").update(`${RUN}-long`).digest("hex"),
      p_authority_id: authority.id,
      p_source_url: SOURCE,
    });
    expect(error).toBeNull();
    expect(data).toHaveLength(1100);
  });
});
