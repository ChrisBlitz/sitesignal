import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../../src/types/database";
import {
  anonClient,
  cleanUp,
  PASSWORD,
  serviceClient,
  signUpConfirmed,
  uniqueEmail,
} from "../helpers/supabase";

type Table = keyof Database["public"]["Tables"];
type Client = ReturnType<typeof anonClient>;
type Account = { client: Client; userId: string; companyId: string };

const created: string[] = [];
const service = serviceClient();
let alpha: Account;
let beta: Account;
let admin: { client: Client; userId: string };
let loner: { client: Client; userId: string };
let loudounId: string;
let fairfaxId: string;
let permitId: string;

const permitRow = (number: string) => ({
  permit_number: number,
  issuing_authority: "Test authority",
  address: "1 Test Way",
  city: "Testville",
  county_id: loudounId,
  project_type: "tenant_improvement",
  issue_date: "2026-01-05",
  description: "Automated test record.",
  source_url: "https://records.test.example/1",
});
const RUN = `RLS-${Date.now()}`;

async function company(name: string): Promise<Account> {
  const account = await signUpConfirmed({ full_name: `${name} Owner`, company_name: name });
  created.push(account.userId);
  const membership = await service
    .from("company_memberships")
    .select("company_id")
    .eq("user_id", account.userId)
    .single();
  const companyId = membership.data!.company_id;
  await service.from("company_counties").insert({ company_id: companyId, county_id: loudounId });
  await service.from("company_specialties").insert({ company_id: companyId, specialty: "office" });
  return { client: account.client, userId: account.userId, companyId };
}

beforeAll(async () => {
  const counties = await service.from("counties").select("id, name");
  loudounId = counties.data!.find((c) => c.name === "Loudoun")!.id;
  fairfaxId = counties.data!.find((c) => c.name === "Fairfax")!.id;

  const permit = await service.from("permits").insert(permitRow(RUN)).select("id").single();
  permitId = permit.data!.id;

  alpha = await company("Alpha RLS");
  beta = await company("Beta RLS");

  loner = await signUpConfirmed({ full_name: "No Company" });
  created.push(loner.userId);

  const email = uniqueEmail("admin");
  const adminUser = await service.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  });
  created.push(adminUser.data.user!.id);
  await service.from("platform_admins").insert({ user_id: adminUser.data.user!.id });
  const client = anonClient();
  await client.auth.signInWithPassword({ email, password: PASSWORD });
  admin = { client, userId: adminUser.data.user!.id };
});

afterAll(async () => {
  await service.from("permits").delete().like("permit_number", `${RUN}%`);
  await cleanUp(created);
});

/**
 * One entry per table: the column that says who a row belongs to, a row an
 * attacker might try to add to Beta, and a change they might try to make.
 * The type makes a new table a compile error until it is covered here.
 */
const TABLES: Record<
  Table,
  {
    ownerColumn: string;
    owner: () => string;
    insert: () => Record<string, unknown>;
    update: Record<string, unknown>;
  }
> = {
  users: {
    ownerColumn: "id",
    owner: () => beta.userId,
    insert: () => ({ id: beta.userId, email: "x@test.example" }),
    update: { name: "Hijacked" },
  },
  companies: {
    ownerColumn: "id",
    owner: () => beta.companyId,
    insert: () => ({ name: "Planted" }),
    update: { name: "Hijacked" },
  },
  company_memberships: {
    ownerColumn: "user_id",
    owner: () => beta.userId,
    insert: () => ({ company_id: beta.companyId, user_id: loner.userId }),
    update: { role: "member" },
  },
  platform_admins: {
    ownerColumn: "user_id",
    owner: () => admin.userId,
    insert: () => ({ user_id: loner.userId }),
    update: { created_at: "2000-01-01T00:00:00Z" },
  },
  permits: {
    ownerColumn: "id",
    owner: () => permitId,
    insert: () => permitRow(`${RUN}-planted`),
    update: { research_status: "qualified" },
  },
  counties: {
    ownerColumn: "id",
    owner: () => fairfaxId,
    insert: () => ({ name: "Planted", state: "VA", is_live: true }),
    update: { is_live: true },
  },
  company_counties: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ company_id: beta.companyId, county_id: fairfaxId }),
    update: { county_id: "00000000-0000-0000-0000-000000000000" },
  },
  company_specialties: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ company_id: beta.companyId, specialty: "medical" }),
    update: { specialty: "medical" },
  },
};

/** The rows as the database really holds them, past all policies. */
async function truth(table: Table) {
  const { ownerColumn, owner } = TABLES[table];
  const { data, error } = await service.from(table).select("*").eq(ownerColumn, owner());
  if (error) throw error;
  return data;
}

// The county list is shared reference data, not anyone's private row.
const SHARED: Table[] = ["counties"];

describe.each([
  ["another company's user", () => alpha.client],
  ["a user with no company", () => loner.client],
  ["a signed-out visitor", () => anonClient()],
])("%s", (actor, client) => {
  describe.each(Object.keys(TABLES) as Table[])("on %s", (table) => {
    const { ownerColumn, owner, insert, update } = TABLES[table];
    // The loose type lets one test body drive every table.
    const from = () => client().from(table) as unknown as ReturnType<Client["from"]>;

    it("cannot read the row", async () => {
      const { data } = await client().from(table).select("*").eq(ownerColumn, owner());
      const signedIn = actor !== "a signed-out visitor";
      if (SHARED.includes(table) && signedIn) expect(data).toHaveLength(1);
      else expect(data ?? []).toEqual([]);
    });

    it("cannot add a row", async () => {
      const { error } = await from().insert(insert() as never);
      expect(error?.code).toBe("42501");
    });

    it("cannot change the row", async () => {
      const before = await truth(table);
      expect(before).toHaveLength(1);
      await from()
        .update(update as never)
        .eq(ownerColumn, owner());
      expect(await truth(table)).toEqual(before);
    });

    it("cannot delete the row", async () => {
      const { error } = await from().delete().eq(ownerColumn, owner());
      expect(error?.code).toBe("42501");
      expect(await truth(table)).toHaveLength(1);
    });
  });
});

describe("a customer on their own account", () => {
  it("reads their company, areas and specialties", async () => {
    const [companies, areas, specialties] = await Promise.all([
      alpha.client.from("companies").select("id"),
      alpha.client.from("company_counties").select("company_id"),
      alpha.client.from("company_specialties").select("company_id"),
    ]);
    expect(companies.data).toEqual([{ id: alpha.companyId }]);
    expect(areas.data).toEqual([{ company_id: alpha.companyId }]);
    expect(specialties.data).toEqual([{ company_id: alpha.companyId }]);
  });

  it("can edit their company profile and their own preferences", async () => {
    const profile = await alpha.client
      .from("companies")
      .update({ name: "Alpha Renamed", website: "alpha.test.example", phone: "703-555-0100" })
      .eq("id", alpha.companyId)
      .select("name, website");
    expect(profile.data).toEqual([{ name: "Alpha Renamed", website: "alpha.test.example" }]);

    const prefs = await alpha.client
      .from("users")
      .update({ report_emails: false })
      .eq("id", alpha.userId)
      .select("report_emails");
    expect(prefs.data).toEqual([{ report_emails: false }]);
  });

  it.each([
    ["status", { status: "active" }],
    ["Stripe customer id", { stripe_customer_id: "cus_forged" }],
    ["id", { id: "00000000-0000-0000-0000-000000000000" }],
    ["created date", { created_at: "2000-01-01T00:00:00Z" }],
  ])("cannot change their %s", async (_label, change) => {
    const { error } = await alpha.client.from("companies").update(change).eq("id", alpha.companyId);
    expect(error?.code).toBe("42501");
  });

  it("cannot slip a forbidden column in beside an allowed one", async () => {
    const { error } = await alpha.client
      .from("companies")
      .update({ phone: "703-555-0199", status: "active" })
      .eq("id", alpha.companyId);
    expect(error?.code).toBe("42501");
    const after = await service
      .from("companies")
      .select("phone, status")
      .eq("id", alpha.companyId)
      .single();
    expect(after.data).toEqual({ phone: "703-555-0100", status: "paused" });
  });

  it("cannot change their email outside the auth service", async () => {
    const { error } = await alpha.client
      .from("users")
      .update({ email: "other@test.example" })
      .eq("id", alpha.userId);
    expect(error?.code).toBe("42501");
  });

  it("cannot remove their own service areas or specialties directly", async () => {
    const area = await alpha.client.from("company_counties").delete().eq("company_id", alpha.companyId);
    expect(area.error?.code).toBe("42501");
    const specialty = await alpha.client
      .from("company_specialties")
      .delete()
      .eq("company_id", alpha.companyId);
    expect(specialty.error?.code).toBe("42501");
  });

  it("is rejected by the database for an over-long value", async () => {
    const { error } = await alpha.client
      .from("companies")
      .update({ website: "x".repeat(201) })
      .eq("id", alpha.companyId);
    expect(error?.code).toBe("23514");
  });
});

describe("an admin", () => {
  it("reads every company and its settings", async () => {
    const ids = [alpha.companyId, beta.companyId];
    const companies = await admin.client.from("companies").select("id").in("id", ids);
    expect(companies.data).toHaveLength(2);
    const areas = await admin.client.from("company_counties").select("company_id").in("company_id", ids);
    expect(areas.data).toHaveLength(2);
    const users = await admin.client.from("users").select("id").in("id", [alpha.userId, beta.userId]);
    expect(users.data).toHaveLength(2);
  });

  it("cannot write customer data through a browser session", async () => {
    await admin.client.from("companies").update({ name: "Edited" }).eq("id", beta.companyId);
    const after = await service.from("companies").select("name").eq("id", beta.companyId).single();
    expect(after.data?.name).toBe("Beta RLS");

    const promote = await admin.client.from("platform_admins").insert({ user_id: loner.userId });
    expect(promote.error?.code).toBe("42501");
  });

  it("stops seeing other companies as soon as admin rights are removed", async () => {
    await service.from("platform_admins").delete().eq("user_id", admin.userId);
    const companies = await admin.client.from("companies").select("id");
    expect(companies.data).toEqual([]);
    await service.from("platform_admins").insert({ user_id: admin.userId });
  });
});

describe("permits", () => {
  it("can be added and read by an admin, who is recorded as the author", async () => {
    const { data, error } = await admin.client
      .from("permits")
      .insert(permitRow(`${RUN}-A`))
      .select("created_by, research_status")
      .single();
    expect(error).toBeNull();
    expect(data).toEqual({ created_by: admin.userId, research_status: "new" });
  });

  it("can't be given a status, author or date by an admin session", async () => {
    for (const forged of [
      { research_status: "qualified" },
      { created_by: alpha.userId },
      { created_at: "2000-01-01T00:00:00Z" },
    ]) {
      const { error } = await admin.client
        .from("permits")
        .insert({ ...permitRow(`${RUN}-F`), ...forged });
      expect(error?.code).toBe("42501");
    }
  });

  it("can't be added twice, whatever the capitals or spaces", async () => {
    const { error } = await admin.client.from("permits").insert({
      ...permitRow(`  ${RUN.toLowerCase()} `),
      issuing_authority: " TEST AUTHORITY ",
    });
    expect(error?.code).toBe("23505");
  });

  it("allows the same number from a different authority", async () => {
    const { error } = await admin.client
      .from("permits")
      .insert({ ...permitRow(RUN), issuing_authority: "Another authority" });
    expect(error).toBeNull();
  });

  it.each([
    ["a script link", { source_url: "javascript:alert(1)" }],
    ["an unknown project type", { project_type: "demolition" }],
    ["a blank description", { description: "   " }],
  ])("are refused by the database with %s", async (_label, bad) => {
    const { error } = await admin.client
      .from("permits")
      .insert({ ...permitRow(`${RUN}-B`), ...bad });
    expect(error?.code).toBe("23514");
  });
});

describe("helpers", () => {
  it("are not callable through the API", async () => {
    const { error } = await alpha.client.rpc("is_admin" as never);
    expect(error).not.toBeNull();
  });
});
