import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ownerSql, ownerWrite, sqlText } from "../helpers/database";
import {
  anonClient,
  cleanUp,
  createAdmin,
  saveSettings,
  serviceClient,
  signUpConfirmed,
} from "../helpers/supabase";

const service = serviceClient();
const RUN = `CO-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let loudoun: string;
let fairfax: string;

beforeAll(async () => {
  const counties = await service.from("counties").select("id, name");
  loudoun = counties.data!.find((c) => c.name === "Loudoun")!.id;
  fairfax = counties.data!.find((c) => c.name === "Fairfax")!.id;
  admin = await createAdmin();
  users.push(admin.userId);
});

afterAll(() => cleanUp(users));

async function customer({ onboard = true } = {}) {
  const account = await signUpConfirmed(
    { full_name: "Owner", company_name: `${RUN} ${users.length}` },
    undefined,
    { onboard },
  );
  users.push(account.userId);
  const { data } = await account.client.from("companies").select("id").single();
  return { ...account, companyId: data!.id };
}

async function read(companyId: string) {
  const { data, error } = await admin.client
    .from("companies")
    .select(
      `*, account_status, areas:company_counties(county_id), waitlist:company_waitlist(county_id),
       specialties:company_specialties(specialty)`,
    )
    .eq("id", companyId)
    .single();
  if (error) throw error;
  return data;
}

const block = (companyId: string, blocked: boolean, reason = "Payment dispute") =>
  admin.client.rpc("set_company_block", {
    p_company_id: companyId,
    p_blocked: blocked,
    p_reason: reason,
  });

describe("onboarding", () => {
  it("is not done until a county and a specialty are saved", async () => {
    const it_ = await customer({ onboard: false });
    expect(await read(it_.companyId)).toMatchObject({
      onboarded_at: null,
      account_status: "setup_incomplete",
    });
    expect((await saveSettings(it_.client)).data).toBe("saved");
    const after = await read(it_.companyId);
    expect(after.onboarded_at).not.toBeNull();
    expect(after).toMatchObject({
      account_status: "no_subscription",
      areas: [{ county_id: loudoun }],
      specialties: [{ specialty: "office" }],
    });
  });

  it.each([
    ["no county", { p_counties: [] }, "no_county"],
    ["no specialty", { p_specialties: [] }, "no_specialty"],
    ["an uncovered county as a service area", { p_counties: ["fairfax"] }, "county_not_live"],
    ["a covered county on the waitlist", { p_waitlist: ["loudoun"] }, "county_live"],
  ])("is refused with %s, changing nothing", async (_label, over, message) => {
    const account = await customer({ onboard: false });
    const real = JSON.parse(
      JSON.stringify(over).replace("fairfax", fairfax).replace("loudoun", loudoun),
    );
    const { error } = await saveSettings(account.client, real);
    expect(error).toMatchObject({ code: "23514", message });
    expect(await read(account.companyId)).toMatchObject({
      onboarded_at: null,
      areas: [],
      specialties: [],
    });
  });

  it("refuses an unknown county or specialty", async () => {
    const account = await customer({ onboard: false });
    for (const over of [
      { p_counties: ["00000000-0000-0000-0000-000000000000"] },
      { p_specialties: ["residential"] },
    ]) {
      expect((await saveSettings(account.client, over)).error).not.toBeNull();
    }
    expect((await read(account.companyId)).onboarded_at).toBeNull();
  });

  it("puts a company with only an uncovered county on the waitlist, never in a service area", async () => {
    const account = await customer({ onboard: false });
    const saved = await saveSettings(account.client, { p_counties: [], p_waitlist: [fairfax] });
    expect(saved.data).toBe("saved");
    expect(await read(account.companyId)).toMatchObject({
      account_status: "waitlist",
      areas: [],
      waitlist: [{ county_id: fairfax }],
    });
  });

  it("can't be given an uncovered county even past the function", async () => {
    const account = await customer();
    const direct = await service
      .from("company_counties")
      .insert({ company_id: account.companyId, county_id: fairfax });
    expect(direct.error).toMatchObject({ code: "23514", message: "county_not_live" });
  });
});

describe("settings", () => {
  it("keeps at least one county and one specialty on every path", async () => {
    const account = await customer();
    const where = { company_id: account.companyId };
    const areas = await service.from("company_counties").delete().match(where);
    expect(areas.error).toMatchObject({ code: "23514", message: "no_county" });
    const skills = await service.from("company_specialties").delete().match(where);
    expect(skills.error).toMatchObject({ code: "23514", message: "no_specialty" });
    const after = await read(account.companyId);
    expect(after.areas).toHaveLength(1);
    expect(after.specialties).toHaveLength(1);
  });

  it("replaces choices and tidies optional fields", async () => {
    const account = await customer();
    const saved = await saveSettings(account.client, {
      p_name: "  Renamed  ",
      p_employee_range: "6-15",
      p_specialties: ["medical", "medical"],
    });
    expect(saved.data).toBe("saved");
    expect(await read(account.companyId)).toMatchObject({
      name: "Renamed",
      website: null,
      phone: null,
      employee_range: "6-15",
      specialties: [{ specialty: "medical" }],
    });
  });

  it.each([
    ["a blank name", { p_name: "   " }],
    ["an invisible name", { p_name: "\u200b\u2060" }],
    ["an invisible phone", { p_phone: "\u200b" }],
    ["an invisible website", { p_website: "\u3164" }],
    ["an unknown size", { p_employee_range: "500" }],
  ])("refuses %s", async (_label, over) => {
    const account = await customer();
    const before = await read(account.companyId);
    expect((await saveSettings(account.client, over)).error?.code).toBe("23514");
    expect(await read(account.companyId)).toEqual(before);
  });

  it("refuses a save made from an out-of-date page", async () => {
    const account = await customer();
    const old = (await read(account.companyId)).updated_at;
    expect((await saveSettings(account.client, { p_phone: "703-555-0101" })).data).toBe("saved");
    const late = await saveSettings(account.client, { p_version: old, p_phone: "703-555-0199" });
    expect(late.data).toBe("stale");
    expect((await read(account.companyId)).phone).toBe("703-555-0101");
  });

  it("lets only one of two saves made at once through", async () => {
    const account = await customer();
    for (let i = 0; i < 5; i += 1) {
      const seen = (await read(account.companyId)).updated_at;
      const results = await Promise.all([
        saveSettings(account.client, { p_version: seen, p_specialties: ["office"] }),
        saveSettings(account.client, { p_version: seen, p_specialties: ["medical"] }),
      ]);
      expect(results.map((r) => r.data).toSorted()).toEqual(["saved", "stale"]);
      expect((await read(account.companyId)).specialties).toHaveLength(1);
    }
  });

  it("only ever touches the caller's own company", async () => {
    const [mine, theirs] = [await customer(), await customer()];
    const before = await read(theirs.companyId);
    await saveSettings(mine.client, { p_name: "Mine only" });
    expect(await read(theirs.companyId)).toEqual(before);
  });

  it("is refused to admins, visitors and ended sessions", async () => {
    const account = await customer();
    const version = (await read(account.companyId)).updated_at;
    const args = {
      p_version: version,
      p_name: "X",
      p_website: "",
      p_phone: "",
      p_employee_range: "",
      p_counties: [loudoun],
      p_waitlist: [],
      p_specialties: ["office"],
    };
    expect((await admin.client.rpc("save_company_settings", args)).error?.code).toBe("42501");
    expect((await anonClient().rpc("save_company_settings", args)).error?.code).toBe("42501");
    ownerSql(`delete from auth.sessions where user_id = ${sqlText(account.userId)}`);
    expect((await account.client.rpc("save_company_settings", args)).error?.code).toBe("42501");
    expect((await read(account.companyId)).name).not.toBe("X");
  });
});

describe("the manual block", () => {
  it("records who, when and why, both ways, and shows as blocked", async () => {
    const account = await customer();
    expect((await block(account.companyId, true, "  Chargeback  ")).data).toBe("saved");
    expect(await read(account.companyId)).toMatchObject({ account_status: "blocked" });
    expect((await block(account.companyId, false, "Resolved")).data).toBe("saved");
    expect(await read(account.companyId)).toMatchObject({
      account_status: "no_subscription",
      blocked_at: null,
    });

    const events = await admin.client
      .from("company_status_events")
      .select("*")
      .eq("company_id", account.companyId)
      .order("id");
    expect(events.data).toMatchObject([
      { blocked: true, reason: "Chargeback", actor_id: admin.userId, actor_email: admin.email },
      { blocked: false, reason: "Resolved", actor_id: admin.userId },
    ]);
    expect(events.data!.every((e) => !Number.isNaN(Date.parse(e.at)))).toBe(true);
  });

  it("needs a reason and a change to make", async () => {
    const account = await customer();
    for (const reason of ["", "   ", "\u200b", "x".repeat(501)]) {
      expect((await block(account.companyId, true, reason)).error?.code).toBe("23514");
    }
    expect((await block(account.companyId, false)).data).toBe("stale");
    expect((await read(account.companyId)).blocked_at).toBeNull();
  });

  it("records one event when two admins block at once", async () => {
    const account = await customer();
    const results = await Promise.all([block(account.companyId, true), block(account.companyId, true)]);
    expect(results.map((r) => r.data).toSorted()).toEqual(["saved", "stale"]);
    const events = await admin.client
      .from("company_status_events")
      .select("id")
      .eq("company_id", account.companyId);
    expect(events.data).toHaveLength(1);
  });

  it("can't be lifted, read or forged by the customer or the server key", async () => {
    const account = await customer();
    await block(account.companyId, true, "Internal note");
    const id = account.companyId;

    const lift = await account.client.rpc("set_company_block", {
      p_company_id: id,
      p_blocked: false,
      p_reason: "Let me in",
    });
    expect(lift.error?.code).toBe("42501");
    const history = await account.client.from("company_status_events").select("*");
    expect(history.data).toEqual([]);
    const row = await account.client.from("companies").select("*").single();
    expect(JSON.stringify(row.data)).not.toContain("Internal note");

    const attempts = [
      await service.from("companies").update({ blocked_at: null }).eq("id", id),
      await service.from("companies").update({ onboarded_at: null }).eq("id", id),
      await service.from("company_status_events").delete().eq("company_id", id),
      await service.from("company_status_events").update({ reason: "x" }).eq("company_id", id),
      await service.from("company_status_events").insert({
        company_id: id,
        blocked: false,
        reason: "x",
        actor_id: admin.userId,
        actor_email: "x@test.example",
      }),
    ];
    expect(attempts.map((a) => a.error?.code)).toEqual(Array(attempts.length).fill("42501"));
    // Deleting the company would take its history with it, so that is refused too.
    expect((await service.from("companies").delete().eq("id", id)).error?.code).toBe("23503");
    const emptied = ownerWrite(
      "begin; set local role service_role; truncate public.company_status_events",
    );
    expect(emptied.error?.code).toBe("42501");
    expect((await read(id)).blocked_at).not.toBeNull();
  });

  it("leaves a blocked customer able to change settings", async () => {
    const account = await customer();
    await block(account.companyId, true);
    expect((await saveSettings(account.client, { p_phone: "703-555-0102" })).data).toBe("saved");
    expect((await read(account.companyId)).account_status).toBe("blocked");
  });
});

describe("a company with text from before M10", () => {
  it("can still be blocked, unblocked and saved, and keeps the text until then", async () => {
    const account = await customer();
    // Only the database owner can write these now; the trigger is off for this one statement.
    ownerSql(`
      begin;
      alter table public.companies disable trigger companies_check_text;
      update public.companies set employee_range = 'about 10', phone = e'\\u200b'
       where id = ${sqlText(account.companyId)};
      alter table public.companies enable trigger companies_check_text;
      commit;
    `);

    expect((await block(account.companyId, true)).data).toBe("saved");
    expect((await block(account.companyId, false)).data).toBe("saved");
    expect((await read(account.companyId)).employee_range).toBe("about 10");

    const refused = await saveSettings(account.client, { p_employee_range: "about 20" });
    expect(refused.error?.code).toBe("23514");
    expect((await saveSettings(account.client, { p_employee_range: "6-15" })).data).toBe("saved");
    expect((await read(account.companyId)).employee_range).toBe("6-15");
  });
});

describe("the admin list", () => {
  it("finds a company by name or email, and filters by status", async () => {
    const account = await customer();
    const find = async (column: string, pattern: string) =>
      (
        await admin.client
          .from("companies")
          .select("id")
          .eq("id", account.companyId)
          .filter(column, "ilike", pattern)
      ).data!.length;
    expect(await find("company_search", `%${RUN.toLowerCase()}%`)).toBe(1);
    expect(await find("company_search", `%${account.email}%`)).toBe(1);
    expect(await find("account_status", "no_subscription")).toBe(1);
    expect(await find("account_status", "blocked")).toBe(0);
  });
});
