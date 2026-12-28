import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  anonClient,
  cleanUp,
  createAdmin,
  loudounAuthority,
  qualifyPermit,
  retirePermits,
  serviceClient,
  signUpConfirmed,
} from "../helpers/supabase";
import { ownerInsert, ownerUpdate } from "../helpers/database";

// One lead per business per location, whole-word addresses, and confirmation dates.
const RUN = `LOC-${Date.now()}`;
const service = serviceClient();
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let authority: { id: string; county_id: string };
let count = 0;

beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
  authority = await loudounAuthority();
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

/** Every test uses its own town, so no test sees another's addresses. */
const town = (label: string) => `${RUN} ${label}`.slice(0, 80);
const named = (label: string) => `${label} ${RUN}`;

async function permit(address: string, city: string) {
  const { data, error } = await service
    .from("permits")
    .insert({
      permit_number: `${RUN}-${++count}`,
      issuing_authority_id: authority.id,
      address,
      city,
      county_id: authority.county_id,
      project_type: "tenant_improvement",
      issue_date: "2026-01-05",
      description: "Automated test record.",
      source_url: "https://records.test.example/1",
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

async function save(permitId: string, businessName: string, version: string | null = null) {
  const { data, error } = await admin.client.rpc("save_research", {
    p_permit_id: permitId,
    p_version: version as never,
    p_values: { businessName },
  });
  if (error) throw error;
  return data as { status: string; leadId: string };
}

async function lead(id: string) {
  const { data, error } = await service.from("leads").select("*").eq("id", id).single();
  if (error) throw error;
  return data;
}

async function group(fn: "attach_permit" | "detach_permit" | "set_main_permit", leadId: string, permitId: string) {
  const { data, error } = await admin.client.rpc(fn, {
    p_lead_id: leadId,
    p_version: (await lead(leadId)).updated_at,
    p_permit_id: permitId,
  });
  if (error) throw error;
  return data;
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

async function conflicts(permitId: string) {
  const { data, error } = await admin.client.rpc("lead_conflicts", { p_permit_id: permitId });
  if (error) throw error;
  return data;
}

const qualify = (permitId: string) =>
  service.from("permits").update({ research_status: "qualified" }).eq("id", permitId);

describe("the same location written differently", () => {
  const city = town("Same");
  const name = named("Variant Dental");

  beforeAll(async () => {
    expect((await save(await permit("100 North Kettle Court, Suite 200", city), name)).status).toBe("saved");
  });

  it.each([
    "100 North Kettle Court, Ste 200",
    "100 North Kettle Court, Ste. 200",
    "100 North Kettle Court #200",
    "100 North Kettle Court, Suite #200",
    "100 North Kettle Court, Unit 200",
    "100 North Kettle Court Suite200",
    "100 N Kettle Ct, Suite 200",
    "100 N. Kettle Ct.,  SUITE 200.",
    "100 North Kettle Court",
    "100 North Kettle Court, Suite 200, VA 20166",
  ])("refuses %s", async (address) => {
    expect((await save(await permit(address, city), name)).status).toBe("duplicate");
  });

  it("refuses a town repeated inside the address", async () => {
    const address = `100 North Kettle Court, Suite 200, ${city}`;
    expect((await save(await permit(address, city), name)).status).toBe("duplicate");
  });

});

describe("business names", () => {
  it.each([
    ["Juniper & Sons", "Juniper and Sons"],
    ["O'Neill Law, P.C.", "ONeill Law"],
    ["Maple Care L.L.C.", "Maple Care"],
  ])("reads %s and %s as one business", async (first, second) => {
    const city = town(second);
    // The run id goes first, so a legal suffix stays at the end of the name.
    expect((await save(await permit("5 Name Rd", city), `${RUN} ${first}`)).status).toBe("saved");
    expect((await save(await permit("5 Name Road", city), `${RUN} ${second}`)).status).toBe("duplicate");
  });

  it("lets a different business share an address", async () => {
    const city = town("Shared");
    expect((await save(await permit("9 Shared Rd", city), named("Alpha Dental"))).status).toBe("saved");
    expect((await save(await permit("9 Shared Rd", city), named("Alpha Legal"))).status).toBe("saved");
  });
});

describe("locations that really are different", () => {
  it("accepts one business at each of them", async () => {
    const city = town("Distinct");
    const name = named("Chain Dental");
    for (const [address, inCity] of [
      ["100 Kettle Ct, Suite 200", city],
      ["100 Kettle Ct, Suite 210", city],
      ["100 Kettle Ct, Floor 3", city],
      ["101 Kettle Ct, Suite 200", city],
      ["100 Kettle Cir, Suite 200", city],
      ["100 N Kettle Ct, Suite 200", city],
      ["100 Kettle Ct, Suite 200", town("Distinct elsewhere")],
    ]) {
      const result = await save(await permit(address, inCity), name);
      expect(result.status, `${address}, ${inCity}`).toBe("saved");
    }
  });

  it.each([
    ["100 Sterling Blvd", "100 Steeplechase Way"],
    ["12 Flint Hill Rd", "12 Floral Ln"],
    ["45 United Ave", "45 Unity Dr"],
    ["7 Suiter St", "7 Sutton St"],
    ["3 Unit Rd", "3 Uplands Rd"],
  ])("never suggests %s for %s", async (first, second) => {
    const city = town(first);
    const a = await permit(first, city);
    await permit(second, city);
    const nearby = await admin.client.rpc("permits_nearby", { p_permit_id: a });
    expect(nearby.data).toEqual([]);
  });

  it("suggests the same building however the unit is written", async () => {
    const city = town("Building");
    const a = await permit("21 Cedar Drive, Suite 1", city);
    await permit("21 Cedar Dr Ste 2", city);
    const nearby = await admin.client.rpc("permits_nearby", { p_permit_id: a });
    expect(nearby.data).toHaveLength(1);
  });
});

describe("every way of making a duplicate", () => {
  it("covers permits that aren't a lead's main one", async () => {
    const city = town("Secondary");
    const name = named("Grouped Office");
    const first = await save(await permit("1 Main Rd", city), name);
    expect(await group("attach_permit", first.leadId, await permit("2 Side Rd", city))).toBe("saved");
    expect((await save(await permit("2 Side Road", city), name)).status).toBe("duplicate");
  });

  it("refuses grouping a permit that would duplicate another lead", async () => {
    const city = town("Attach");
    const name = named("Attach Office");
    await save(await permit("1 First Rd", city), name);
    const second = await save(await permit("2 Second Rd", city), name);
    expect(await group("attach_permit", second.leadId, await permit("1 1st Road", city))).toBe("duplicate");
  });

  it("refuses renaming a lead into another", async () => {
    const city = town("Rename");
    await save(await permit("4 Rename Rd", city), named("Taken Name"));
    const other = await permit("4 Rename Rd", city);
    const draft = await save(other, named("Free Name"));
    const version = (await lead(draft.leadId)).updated_at;
    expect((await save(other, named("Taken Name"), version)).status).toBe("duplicate");
  });

  it("makes one lead when two spellings are saved at once", async () => {
    const city = town("Race");
    const name = named("Race Office");
    const permits = [await permit("8 Race Rd, Suite 5", city), await permit("8 Race Road Ste 5", city)];
    const results = await Promise.all(permits.map((id) => save(id, name)));
    expect(results.map((r) => r.status).sort()).toEqual(["duplicate", "saved"]);
  });

  it("refuses direct database writes too", async () => {
    const city = town("Direct");
    const name = named("Direct Office");
    await save(await permit("6 Direct Rd", city), name);
    const other = await save(await permit("7 Direct Rd", city), name);
    const unnamed = await save(await permit("6 Direct Rd", city), "");

    const spare = await permit("6 Direct Road", city);
    // The server key has no write access at all.
    const key = await service.from("lead_permits").insert({ lead_id: other.leadId, permit_id: spare });
    expect(key.error?.code).toBe("42501");

    // Past the privileges, the triggers still hold.
    const link = ownerInsert("lead_permits", { lead_id: other.leadId, permit_id: spare });
    expect(link.error?.code).toBe("23505");

    const rename = ownerUpdate("leads", { business_name: name }, { id: unnamed.leadId });
    expect(rename.error?.code).toBe("23505");

    const moved = ownerUpdate("lead_permits", { lead_id: other.leadId }, { lead_id: unnamed.leadId });
    expect(moved.error).not.toBeNull();
  });
});

describe("a correction that brings two leads together", () => {
  const city = town("Correction");
  const name = named("Merged Office");
  let olderPermit: string;
  let newerPermit: string;
  let newerLead: string;

  beforeAll(async () => {
    olderPermit = await permit("10 Old Rd", city);
    newerPermit = await permit("11 New Rd", city);
    await save(olderPermit, name);
    newerLead = (await save(newerPermit, name)).leadId;
  });

  it("is accepted, recorded and reported on both", async () => {
    expect(await conflicts(newerPermit)).toEqual([]);
    expect(await correct(newerPermit, { address: "10 Old Road" })).toBe("corrected");

    const history = await service.from("permit_edits").select("kind, reason").eq("permit_id", newerPermit).eq("kind", "correction");
    expect(history.data).toEqual([{ kind: "correction", reason: "The county record was wrong." }]);
    expect(await conflicts(newerPermit)).toMatchObject([{ permit_id: olderPermit, blocks: true }]);
    expect(await conflicts(olderPermit)).toMatchObject([{ permit_id: newerPermit, blocks: false }]);
  });

  it("leaves both drafts editable", async () => {
    for (const id of [olderPermit, newerPermit]) {
      const own = await service.from("lead_permits").select("lead_id").eq("permit_id", id).single();
      const version = (await lead(own.data!.lead_id)).updated_at;
      expect((await save(id, name, version)).status).toBe("saved");
    }
  });

  it("holds the newer lead back from qualification, even from the service key", async () => {
    expect((await qualify(newerPermit)).error?.code).toBe("23505");
    const status = await service.from("permits").select("research_status").eq("id", newerPermit).single();
    expect(status.data?.research_status).toBe("in_research");
  });

  it("holds it back too once the older one is qualified", async () => {
    await qualifyPermit(admin.client, olderPermit);
    expect((await qualify(newerPermit)).error?.code).toBe("23505");
  });

  it("refuses making a conflicting permit the main one", async () => {
    const spare = await permit("12 Spare Rd", city);
    expect(await group("attach_permit", newerLead, spare)).toBe("saved");
    expect(await group("set_main_permit", newerLead, spare)).toBe("saved");
    expect(await group("set_main_permit", newerLead, newerPermit)).toBe("duplicate");
  });
});

describe("no way round the workflow", () => {
  it("refuses an admin qualifying, directly or through a correction", async () => {
    const id = await permit("13 Gate Rd", town("Gate"));
    const direct = await admin.client.from("permits").update({ research_status: "qualified" }).eq("id", id);
    expect(direct.error?.code).toBe("42501");
    await save(id, named("Gate Office"));
    await correct(id, { research_status: "qualified", address: "14 Gate Rd" });
    const row = await service.from("permits").select("research_status").eq("id", id).single();
    expect(row.data?.research_status).toBe("in_research");
  });

  it("refuses customers and visitors the conflict check", async () => {
    const customer = await signUpConfirmed({ full_name: "Loc Customer", company_name: `${RUN} Co` });
    users.push(customer.userId);
    const id = await permit("15 Private Rd", town("Private"));
    for (const client of [customer.client, anonClient()]) {
      const { error } = await client.rpc("lead_conflicts", { p_permit_id: id });
      expect(error?.code).toBe("42501");
    }
  });
});

describe("confirmation dates", () => {
  let leadId: string;
  let unnamed: string;
  let unnamedPermit: string;
  const future = () => new Date(Date.now() + 86_400_000 * 2).toISOString();
  const past = "2025-03-04T12:00:00+00:00";
  const evidence = { reason: "r", evidence_source: "permit_record", evidence_detail: "d" };

  beforeAll(async () => {
    const city = town("Dates");
    leadId = (await save(await permit("16 Date Rd", city), named("Date Office"))).leadId;
    unnamedPermit = await permit("17 Date Rd", city);
    unnamed = (await save(unnamedPermit, "")).leadId;
  });

  // As the database owner: the server key can't write these tables at all.
  const update = (values: Record<string, unknown>, id = leadId) => ownerUpdate("leads", values, { id });

  it("can't be in the future, even written directly", async () => {
    const by = admin.userId;
    expect((update({ address_confirmed_at: future(), address_confirmed_by: by })).error?.code).toBe("23514");
    expect((update({ ...evidence, evidence_confirmed_at: future(), evidence_confirmed_by: by })).error?.code).toBe("23514");
    const contact = ownerUpdate(
      "lead_contacts",
      { value: "703-555-0100", state: "failed", checked_at: future(), checked_by: by },
      { lead_id: leadId, type: "phone" },
    );
    expect(contact.error?.code).toBe("23514");
    for (const verifiedOn of ["2999-01-01", "soon"]) {
      const details = { squareFootage: { value: "1", source: "verified", verifiedOn } };
      expect((update({ details })).error?.code, verifiedOn).toBe("23514");
    }
  });

  it("keeps genuine past dates", async () => {
    const written = update({
      address_confirmed_at: past,
      address_confirmed_by: admin.userId,
      details: { squareFootage: { value: "1", source: "verified", verifiedOn: "2025-03-04" } },
    });
    expect(written.error).toBeNull();
    expect((await lead(leadId)).address_confirmed_at).toBe(past);
  });

  it("won't confirm evidence before there is a business", async () => {
    const direct = update(
      { ...evidence, evidence_confirmed_at: past, evidence_confirmed_by: admin.userId },
      unnamed,
    );
    expect(direct.error?.code).toBe("23514");
    const saved = await admin.client.rpc("save_research", {
      p_permit_id: unnamedPermit,
      p_version: (await lead(unnamed)).updated_at,
      p_values: {
        businessName: "",
        reason: "r",
        evidenceSource: "permit_record",
        evidenceDetail: "d",
        evidenceConfirmation: "now",
      },
    });
    expect(saved.error?.code).toBe("23514");
  });
});
