import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  anonClient,
  cleanUp,
  PASSWORD,
  serviceClient,
  signUpConfirmed,
  uniqueEmail,
} from "../helpers/supabase";

const created: string[] = [];
const service = serviceClient();

async function customer(company: string, extra: Record<string, unknown> = {}) {
  const account = await signUpConfirmed({ full_name: "Test Person", company_name: company, ...extra });
  created.push(account.userId);
  return account;
}

let alpha: Awaited<ReturnType<typeof customer>>;
let beta: Awaited<ReturnType<typeof customer>>;

beforeAll(async () => {
  alpha = await customer("Alpha Cleaning");
  // Tries to smuggle in a role through the only data a user controls at sign-up.
  beta = await customer("Beta Cleaning", { role: "admin", is_admin: true, platform_admin: true });
});

afterAll(() => cleanUp(created));

describe("sign-up", () => {
  it("creates nothing until the email address is confirmed", async () => {
    const email = uniqueEmail("unconfirmed");
    const { data, error } = await anonClient().auth.signUp({
      email,
      password: PASSWORD,
      options: { data: { full_name: "Nobody", company_name: "Ghost Cleaning" } },
    });
    expect(error).toBeNull();
    expect(data.session).toBeNull();
    created.push(data.user!.id);

    const profile = await service.from("users").select("id").eq("id", data.user!.id);
    expect(profile.data).toEqual([]);
    const company = await service.from("companies").select("id").eq("name", "Ghost Cleaning");
    expect(company.data).toEqual([]);
  });

  it("creates one profile, company and owner membership, not blocked", async () => {
    const { data } = await service
      .from("company_memberships")
      .select("role, company:companies(name, blocked_at)")
      .eq("user_id", alpha.userId);
    expect(data).toEqual([{ role: "owner", company: { name: "Alpha Cleaning", blocked_at: null } }]);
  });

  it("never creates an admin, whatever the sign-up data says", async () => {
    const admin = await service.from("platform_admins").select("user_id").eq("user_id", beta.userId);
    expect(admin.data).toEqual([]);
  });
});

describe("what a signed-in customer can reach", () => {
  it("sees only their own profile, company and membership", async () => {
    const users = await alpha.client.from("users").select("id");
    expect(users.data).toEqual([{ id: alpha.userId }]);
    const companies = await alpha.client.from("companies").select("name");
    expect(companies.data).toEqual([{ name: "Alpha Cleaning" }]);
    const memberships = await alpha.client.from("company_memberships").select("user_id");
    expect(memberships.data).toEqual([{ user_id: alpha.userId }]);
  });

  it("cannot make themselves an admin or join another company", async () => {
    const admin = await alpha.client.from("platform_admins").insert({ user_id: alpha.userId });
    expect(admin.error?.code).toBe("42501");

    const other = await beta.client.from("companies").select("id").single();
    const join = await alpha.client
      .from("company_memberships")
      .insert({ company_id: other.data!.id, user_id: alpha.userId });
    expect(join.error?.code).toBe("42501");
  });

  it("cannot change their company or profile directly", async () => {
    const company = await alpha.client
      .from("companies")
      .update({ blocked_at: null })
      .neq("name", "");
    expect(company.error?.code).toBe("42501");

    const profile = await alpha.client
      .from("users")
      .update({ email: "other@test.example" })
      .eq("id", alpha.userId);
    expect(profile.error?.code).toBe("42501");
  });

  it("can read the county list, with only Loudoun live", async () => {
    const { data } = await alpha.client.from("counties").select("name, is_live").order("name");
    expect(data).toEqual([
      { name: "Fairfax", is_live: false },
      { name: "Loudoun", is_live: true },
    ]);
  });
});

describe("signed-out visitors", () => {
  it.each([
    "users",
    "companies",
    "company_memberships",
    "platform_admins",
    "counties",
    "company_counties",
    "company_specialties",
    "company_waitlist",
    "company_status_events",
  ] as const)("cannot read %s", async (table) => {
    const { data, error } = await anonClient().from(table).select("*");
    expect(error?.code).toBe("42501");
    expect(data).toBeNull();
  });
});

describe("database constraints", () => {
  it("keeps admins and company users apart, even for the service role", async () => {
    const { error } = await service.from("platform_admins").insert({ user_id: alpha.userId });
    expect(error?.code).toBe("23514");
  });

  it("allows one company per user and, for now, one user per company", async () => {
    const extra = await service.from("companies").insert({ name: "Extra Cleaning" }).select().single();
    const secondCompany = await service
      .from("company_memberships")
      .insert({ company_id: extra.data!.id, user_id: alpha.userId });
    expect(secondCompany.error?.code).toBe("23505");

    const taken = await service
      .from("company_memberships")
      .select("company_id")
      .eq("user_id", beta.userId)
      .single();
    const loner = await signUpConfirmed({ full_name: "Loner" });
    created.push(loner.userId);
    const secondUser = await service
      .from("company_memberships")
      .insert({ company_id: taken.data!.company_id, user_id: loner.userId });
    expect(secondUser.error?.code).toBe("23505");

    await service.from("companies").delete().eq("id", extra.data!.id);
  });
});
