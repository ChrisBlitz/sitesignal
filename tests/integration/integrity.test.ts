import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cleanUp,
  createAdmin,
  loudounAuthority,
  qualifyPermit,
  retirePermits,
  serviceClient,
  signUpConfirmed,
} from "../helpers/supabase";

const service = serviceClient();
const RUN = `INT-${Date.now()}`;
const created: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let customer: Awaited<ReturnType<typeof signUpConfirmed>>;
let authority: { id: string; county_id: string };
let fairfaxId: string;

beforeAll(async () => {
  authority = await loudounAuthority();
  const county = await service.from("counties").select("id").eq("name", "Fairfax").single();
  fairfaxId = county.data!.id;
  admin = await createAdmin();
  customer = await signUpConfirmed({ full_name: "Casey", company_name: `${RUN} Cleaning` });
  created.push(admin.userId, customer.userId);
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(created);
});

const row = (number: string) => ({
  permit_number: number,
  issuing_authority_id: authority.id,
  address: "1 Test Way",
  city: "Testville",
  county_id: authority.county_id,
  project_type: "tenant_improvement",
  issue_date: "2026-01-05",
  description: "Automated test record.",
  source_url: "https://records.test.example/1",
});

let next = 0;
const number = () => `${RUN}-${next++}`;

async function addPermit(status = "new") {
  const { data, error } = await admin.client.from("permits").insert(row(number())).select("id").single();
  if (error) throw error;
  if (status === "qualified") await qualifyPermit(admin.client, data.id);
  else if (status !== "new") {
    await service.from("permits").update({ research_status: status }).eq("id", data.id);
  }
  return data.id;
}

async function importRows(numbers: string[], file = `${number()}.csv`, extra: object = {}) {
  const { data, error } = await admin.client.rpc("import_permits", {
    p_rows: numbers.map((n, index) => ({ row: index + 2, ...row(n), ...extra })),
    p_commit: true,
    p_file_name: file,
    p_invalid: 1,
  });
  if (error) throw error;
  const record = await service.from("permit_imports").select("*").eq("file_name", file).single();
  return { outcomes: data.map((r) => r.outcome), record: record.data! };
}

const stored = async (id: string) =>
  (await service.from("permits").select("*").eq("id", id).single()).data!;
const idOf = async (permitNumber: string) =>
  (await service.from("permits").select("id").eq("permit_number", permitNumber).is("removed_at", null).single())
    .data!.id;
const history = async (id: string) =>
  (await service.from("permit_edits").select("*").eq("permit_id", id).order("id")).data!;

describe("history and import records are permanent", () => {
  it("can't be written, rewritten or erased with the service key", async () => {
    const id = await addPermit();
    await admin.client.from("permits").update({ city: "Ashburn" }).eq("id", id);
    const { record } = await importRows([number()]);
    const before = await history(id);
    expect(before).toHaveLength(1);

    const attempts = await Promise.all([
      service.from("permit_edits").insert({ permit_id: id, changes: {} }),
      service.from("permit_edits").update({ reason: "rewritten" }).eq("permit_id", id),
      service.from("permit_edits").delete().eq("permit_id", id),
      service.from("permit_imports").insert({
        imported_count: 0,
        duplicate_count: 0,
        failed_count: 0,
        invalid_count: 0,
      }),
      service.from("permit_imports").update({ imported_count: 99 }).eq("id", record.id),
      service.from("permit_imports").delete().eq("id", record.id),
      service.from("permits").delete().eq("id", id),
    ]);
    expect(attempts.map((a) => a.error?.code)).toEqual(Array(7).fill("42501"));
    expect(await history(id)).toEqual(before);
    expect((await stored(id)).city).toBe("Ashburn");
  });

  it("records a change made with the service key", async () => {
    const id = await addPermit();
    await service.from("permits").update({ address: "9 Quiet Change" }).eq("id", id);
    expect(await history(id)).toMatchObject([
      { kind: "edit", editor_email: "", changes: { address: { to: "9 Quiet Change" } } },
    ]);
  });
});

describe("issuing authorities and dates", () => {
  it("lists one active building-permit authority for Loudoun and no town offices", async () => {
    const { data } = await admin.client
      .from("permit_authorities")
      .select("name")
      .eq("active", true)
      .not("name", "like", `%authority`);
    expect(data).toEqual([{ name: "Loudoun County Department of Building and Development" }]);
  });

  it("refuses a county the authority doesn't cover, even for the service key", async () => {
    const { error } = await service.from("permits").insert({ ...row(number()), county_id: fairfaxId });
    expect(error?.code).toBe("23514");
  });

  it("refuses an inactive authority", async () => {
    const off = await service
      .from("permit_authorities")
      .insert({
        name: `${RUN} inactive authority`,
        county_id: authority.county_id,
        source_url: "https://x.test.example",
        active: false,
      })
      .select("id")
      .single();
    const { error } = await admin.client
      .from("permits")
      .insert({ ...row(number()), issuing_authority_id: off.data!.id });
    expect(error?.code).toBe("23514");
  });

  it("treats extra spaces and capitals as the same permit number", async () => {
    const base = number();
    expect((await admin.client.from("permits").insert(row(`${base} A 1`))).error).toBeNull();
    const again = await admin.client.from("permits").insert(row(`  ${base.toLowerCase()}   a  1 `));
    expect(again.error?.code).toBe("23505");
  });

  it("refuses an issue date before 2000, whoever writes it", async () => {
    for (const issue_date of ["1999-12-31", "0026-01-05"]) {
      const { error } = await service.from("permits").insert({ ...row(number()), issue_date });
      expect(error?.code).toBe("23514");
    }
  });
});

describe("imports", () => {
  it("records who, when, the file and what happened, and saves the applicant", async () => {
    const first = number();
    const second = number();
    await importRows([first]);
    const { outcomes, record } = await importRows([first, second], `${RUN}-record.csv`, {
      applicant: "Test Builders",
    });
    expect(outcomes).toEqual(["duplicate", "imported"]);
    expect(record).toMatchObject({
      imported_by: admin.userId,
      importer_email: admin.email,
      imported_count: 1,
      duplicate_count: 1,
      failed_count: 0,
      invalid_count: 1,
    });
    expect(Date.parse(record.imported_at)).not.toBeNaN();
    const permit = await stored(await idOf(second));
    expect(permit).toMatchObject({ applicant: "Test Builders", import_id: record.id, created_by: admin.userId });
  });

  it("records nothing for a preview", async () => {
    const file = `${RUN}-preview.csv`;
    await admin.client.rpc("import_permits", {
      p_rows: [{ row: 2, ...row(number()) }],
      p_commit: false,
      p_file_name: file,
    });
    const { data } = await service.from("permit_imports").select("id").eq("file_name", file);
    expect(data).toEqual([]);
  });

  it("can't be claimed or hidden from a browser session", async () => {
    const { record } = await importRows([number()]);
    const claim = await admin.client.from("permits").insert({ ...row(number()), import_id: record.id });
    const hide = await admin.client
      .from("permits")
      .update({ removed_at: new Date().toISOString() })
      .eq("import_id", record.id);
    expect([claim.error?.code, hide.error?.code]).toEqual(["42501", "42501"]);
  });
});

describe("removing imported permits", () => {
  it("removes only still-New imported ones, keeps them and records why", async () => {
    const [fresh, researched] = [number(), number()];
    const { record } = await importRows([fresh, researched]);
    const freshId = await idOf(fresh);
    const researchedId = await idOf(researched);
    await service.from("permits").update({ research_status: "in_research" }).eq("id", researchedId);
    const manualId = await addPermit();

    const result = await admin.client.rpc("remove_imported_permits", {
      p_reason: "  Wrong file  ",
      p_import_id: record.id,
    });
    expect(result.data).toBe(1);
    expect((await stored(freshId)).removed_at).not.toBeNull();
    expect((await stored(researchedId)).removed_at).toBeNull();

    const manual = await admin.client.rpc("remove_imported_permits", {
      p_reason: "x",
      p_permit_id: manualId,
    });
    expect(manual.data).toBe(0);
    expect((await stored(manualId)).removed_at).toBeNull();

    const [entry] = await history(freshId);
    expect(entry).toMatchObject({
      kind: "removal",
      reason: "Wrong file",
      edited_by: admin.userId,
      editor_email: admin.email,
      changes: { removed_at: { from: null } },
    });
  });

  it("lets a corrected file be imported again, and freezes the removed record", async () => {
    const permitNumber = number();
    const { record } = await importRows([permitNumber]);
    const id = await idOf(permitNumber);
    await admin.client.rpc("remove_imported_permits", { p_reason: "Typo", p_import_id: record.id });

    const edit = await admin.client.from("permits").update({ city: "Ashburn" }).eq("id", id).select("id");
    expect(edit.data).toEqual([]);
    const advance = await service.from("permits").update({ research_status: "qualified" }).eq("id", id);
    expect(advance.error?.code).toBe("23514");
    expect((await importRows([permitNumber])).outcomes).toEqual(["imported"]);
  });

  it("needs a reason and a target", async () => {
    const blank = await admin.client.rpc("remove_imported_permits", {
      p_reason: "   ",
      p_permit_id: await addPermit(),
    });
    const everything = await admin.client.rpc("remove_imported_permits", { p_reason: "All of it" });
    expect([blank.error?.code, everything.error?.code]).toEqual(["23514", "23514"]);
  });
});

describe("correcting a permit past New", () => {
  const correct = async (
    client: typeof admin.client,
    id: string,
    values: Record<string, string>,
    reason = "The record says otherwise",
    version?: string,
  ) =>
    client.rpc("correct_permit", {
      p_id: id,
      p_version: version ?? (await stored(id)).updated_at,
      p_reason: reason,
      p_values: values,
    });

  it.each(["in_research", "qualified", "early_watch", "not_relevant"])(
    "records the old and new value, who, when and why (%s)",
    async (status) => {
      const id = await addPermit(status);
      expect((await correct(admin.client, id, { city: "Hamilton" })).data).toBe("corrected");
      // Moving a qualified lead's permit undoes its confirmations, so it goes back to research.
      const after = status === "qualified" ? "in_research" : status;
      expect(await stored(id)).toMatchObject({ city: "Hamilton", research_status: after });
      const entry = (await history(id)).at(-1)!;
      expect(entry).toMatchObject({
        kind: "correction",
        reason: "The record says otherwise",
        edited_by: admin.userId,
        editor_email: admin.email,
        changes: { city: { from: "Testville", to: "Hamilton" } },
      });
      expect(Date.parse(entry.edited_at)).not.toBeNaN();
    },
  );

  it("changes only the permit's facts", async () => {
    const id = await addPermit("in_research");
    const before = await stored(id);
    await correct(admin.client, id, {
      city: "Hamilton",
      research_status: "qualified",
      removed_at: "2026-01-01T00:00:00Z",
      created_by: customer.userId,
    });
    expect(await stored(id)).toMatchObject({
      research_status: "in_research",
      removed_at: null,
      created_by: before.created_by,
    });
  });

  it("reports a New permit, an old version and no change without writing", async () => {
    const fresh = await addPermit();
    expect((await correct(admin.client, fresh, { city: "Hamilton" })).data).toBe("stale");

    const id = await addPermit("qualified");
    const old = (await stored(id)).updated_at;
    await correct(admin.client, id, { city: "Hamilton" });
    expect((await correct(admin.client, id, { city: "Lovettsville" }, "Late", old)).data).toBe("stale");
    expect((await correct(admin.client, id, { city: "Hamilton" })).data).toBe("unchanged");
    expect((await history(id)).filter((e) => e.kind === "correction")).toHaveLength(1);
  });

  it("needs a reason and obeys the same rules as adding", async () => {
    const id = await addPermit("qualified");
    expect((await correct(admin.client, id, { city: "Hamilton" }, "  ")).error?.code).toBe("23514");
    expect((await correct(admin.client, id, { issue_date: "1999-01-01" })).error?.code).toBe("23514");
    expect((await correct(admin.client, id, { county_id: fairfaxId })).error?.code).toBe("23514");
    expect((await stored(id)).city).toBe("Testville");
  });

  it("doesn't leak a reason into the next ordinary change", async () => {
    const id = await addPermit("qualified");
    await correct(admin.client, id, { city: "Hamilton" });
    await service.from("permits").update({ city: "Sterling" }).eq("id", id);
    expect((await history(id)).at(-1)).toMatchObject({ kind: "edit", reason: "" });
  });
});

describe("who may remove and correct", () => {
  it("refuses a customer", async () => {
    const id = await addPermit("qualified");
    const version = (await stored(id)).updated_at;
    const correction = await customer.client.rpc("correct_permit", {
      p_id: id,
      p_version: version,
      p_reason: "x",
      p_values: { city: "Hijacked" },
    });
    const removal = await customer.client.rpc("remove_imported_permits", { p_reason: "x", p_permit_id: id });
    expect([correction.error?.code, removal.error?.code]).toEqual(["42501", "42501"]);
    expect((await stored(id)).city).toBe("Testville");
  });

  it("refuses an admin's token once its session has ended", async () => {
    const leaver = await createAdmin();
    created.push(leaver.userId);
    const id = await addPermit("qualified");
    const version = (await stored(id)).updated_at;
    await leaver.client.auth.signOut();

    const rpc = (name: string, body: object) =>
      fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: {
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
          Authorization: `Bearer ${leaver.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    const responses = await Promise.all([
      rpc("correct_permit", { p_id: id, p_version: version, p_reason: "x", p_values: { city: "X" } }),
      rpc("remove_imported_permits", { p_reason: "x", p_permit_id: id }),
      rpc("import_permits", { p_rows: [{ row: 2, ...row(number()) }], p_commit: true }),
    ]);
    expect(responses.map((r) => r.status)).toEqual([403, 403, 403]);
    expect((await stored(id)).city).toBe("Testville");
  });
});
