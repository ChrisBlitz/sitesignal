import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { subscriptionAccess, type SubscriptionState } from "../../src/lib/billing/subscription";
import { periodContaining } from "../../src/lib/billing/periods";
import { ownerSql, ownerUpdate, ownerWrite, sqlText } from "../helpers/database";
import {
  anonClient,
  cleanUp,
  createAdmin,
  loudounAuthority,
  qualifyPermit,
  retirePermits,
  saveSettings,
  serviceClient,
  signUpConfirmed,
  subscribe,
} from "../helpers/supabase";

const service = serviceClient();
const RUN = `MT-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let authority: Awaited<ReturnType<typeof loudounAuthority>>;
let counties: { loudoun: string; fairfax: string };
let next = 0;
/** Fairfax isn't live, and only an authority of that county may issue its permits. */
let fairfaxAuthority: string;

beforeAll(async () => {
  const { data } = await service.from("counties").select("id, name");
  counties = {
    loudoun: data!.find((c) => c.name === "Loudoun")!.id,
    fairfax: data!.find((c) => c.name === "Fairfax")!.id,
  };
  authority = await loudounAuthority();
  admin = await createAdmin();
  users.push(admin.userId);
  const made = await service
    .from("permit_authorities")
    .insert({ name: `${RUN} authority`, county_id: counties.fairfax, source_url: "https://x.test.example" })
    .select("id")
    .single();
  if (made.error) throw made.error;
  fairfaxAuthority = made.data.id;
});

afterAll(async () => {
  await service.from("permit_authorities").update({ active: false }).eq("id", fairfaxAuthority);
  await retirePermits(RUN);
  await cleanUp(users);
});

async function permit(county = counties.loudoun) {
  const n = next++;
  const { data, error } = await service
    .from("permits")
    .insert({
      permit_number: `${RUN}-${n}`,
      issuing_authority_id: county === counties.fairfax ? fairfaxAuthority : authority.id,
      address: `${100 + n} ${RUN} Way`,
      city: "Ashburn",
      county_id: county,
      project_type: "tenant_improvement",
      issue_date: "2026-02-24",
      description: "Automated test record.",
      source_url: "https://records.test.example/1",
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

/** A qualified medical-office lead. */
async function lead(county?: string) {
  const permitId = await permit(county);
  const id = await qualifyPermit(admin.client, permitId, `${RUN} Practice ${next}`);
  return { id, permitId };
}

async function company({
  subscribed = true,
  onboard = true,
  specialties = ["office", "medical"],
} = {}) {
  const account = await signUpConfirmed(
    { full_name: "Owner", company_name: `${RUN} Co ${users.length}-${next++}` },
    undefined,
    { onboard: false },
  );
  users.push(account.userId);
  if (onboard) {
    const saved = await saveSettings(account.client, { p_specialties: specialties });
    if (saved.error) throw saved.error;
  }
  const { data } = await account.client.from("companies").select("id").single();
  if (subscribed) await subscribe(data!.id);
  return { ...account, id: data!.id };
}

const version = async (leadId: string) =>
  (await service.from("leads").select("updated_at").eq("id", leadId).single()).data!.updated_at;

async function assign(leadId: string, companyId: string, seen?: string, client = admin.client) {
  const { data, error } = await client.rpc("assign_lead", {
    p_lead_id: leadId,
    p_company_id: companyId,
    p_version: seen ?? (await version(leadId)),
  });
  if (error) throw error;
  return data;
}

/** What the Matching screen is told about this company. */
async function shown(leadId: string, companyId: string) {
  const { data, error } = await admin.client.rpc("matching_companies", { p_lead_id: leadId });
  if (error) throw error;
  return data.find((c) => c.company_id === companyId)!;
}

const holders = async (leadId: string) =>
  (
    await service.from("lead_assignments").select("company_id").eq("lead_id", leadId)
  ).data!.map((a) => a.company_id);

const history = async (leadId: string) =>
  (
    await service
      .from("assignment_events")
      .select("company_id, kind, reason, actor_id")
      .eq("lead_id", leadId)
      .order("id")
  ).data!;

/** Both the screen's answer and the refusal, which must agree and change nothing. */
async function refused(leadId: string, companyId: string, reason: string) {
  const before = await holders(leadId);
  expect((await shown(leadId, companyId)).problem).toBe(reason);
  expect(await assign(leadId, companyId)).toBe(reason);
  expect(await holders(leadId)).toEqual(before);
}

const block = async (companyId: string, blocked = true) => {
  const { data, error } = await admin.client.rpc("set_company_block", {
    p_company_id: companyId,
    p_blocked: blocked,
    p_reason: "Test",
  });
  if (error) throw error;
  return data;
};

const reopen = async (l: { id: string; permitId: string }) => {
  const { data, error } = await admin.client.rpc("reopen_research", {
    p_permit_id: l.permitId,
    p_version: await version(l.id),
    p_reason: "Checking again",
  });
  if (error) throw error;
  return data;
};

const markIncorrect = async (leadId: string) => {
  const { data, error } = await admin.client.rpc("mark_lead_incorrect", {
    p_lead_id: leadId,
    p_version: await version(leadId),
    p_reason: "Wrong business",
  });
  if (error) throw error;
  return data;
};

/** Sends an assignment, which nothing in the app does yet. */
function deliver(leadId: string, companyId: string, at = new Date().toISOString()) {
  const result = ownerUpdate(
    "lead_assignments",
    { delivered_at: at },
    { lead_id: leadId, company_id: companyId },
  );
  if (result.error) throw new Error(result.error.message);
}

const assignment = async (leadId: string, companyId: string) =>
  (
    await service
      .from("lead_assignments")
      .select("*")
      .eq("lead_id", leadId)
      .eq("company_id", companyId)
      .single()
  ).data!;

const remove = async (assignmentId: string) => {
  const { data, error } = await admin.client.rpc("remove_assignment", {
    p_assignment_id: assignmentId,
  });
  if (error) throw error;
  return data;
};

describe("assigning", () => {
  it("records the assignment and who made it", async () => {
    const [l, c] = [await lead(), await company()];
    expect((await shown(l.id, c.id)).problem).toBeNull();
    expect(await assign(l.id, c.id)).toBe("assigned");
    expect(await assignment(l.id, c.id)).toMatchObject({
      assigned_by: admin.userId,
      assigned_by_email: admin.email,
      delivered_at: null,
      delivered: null,
    });
    expect(await history(l.id)).toEqual([
      { company_id: c.id, kind: "assigned", reason: "", actor_id: admin.userId },
    ]);
    expect(await shown(l.id, c.id)).toMatchObject({
      problem: "already_assigned",
      waiting_leads: 1,
      delivered_leads: 0,
    });
  });

  it("gives a lead to three companies and no more, and none twice", async () => {
    const l = await lead();
    const [a, b, c, d] = [await company(), await company(), await company(), await company()];
    for (const one of [a, b, c]) expect(await assign(l.id, one.id)).toBe("assigned");
    await refused(l.id, a.id, "already_assigned");
    await refused(l.id, d.id, "lead_full");
  });

  it("refuses a lead that isn't qualified, or is incorrect", async () => {
    const c = await company();
    const reopened = await lead();
    await reopen(reopened);
    await refused(reopened.id, c.id, "lead_not_qualified");

    const wrong = await lead();
    await markIncorrect(wrong.id);
    await refused(wrong.id, c.id, "lead_not_qualified");
  });

  it("refuses a lead from a county that isn't live", async () => {
    const [l, c] = [await lead(counties.fairfax), await company()];
    await refused(l.id, c.id, "county_not_live");
  });

  it("refuses a company that is blocked, not set up, or elsewhere", async () => {
    const l = await lead();
    const blocked = await company();
    await block(blocked.id);
    await refused(l.id, blocked.id, "company_blocked");

    await refused(l.id, (await company({ onboard: false })).id, "setup_incomplete");

    const waiting = await company({ onboard: false });
    await saveSettings(waiting.client, { p_counties: [], p_waitlist: [counties.fairfax] });
    await refused(l.id, waiting.id, "outside_service_area");
  });

  it("matches the specialty to the business", async () => {
    const [l, office] = [await lead(), await company({ specialties: ["office"] })];
    await refused(l.id, office.id, "wrong_specialty");
  });

  it("needs a subscription that is still giving service", async () => {
    const l = await lead();
    const none = await company({ subscribed: false });
    await refused(l.id, none.id, "no_subscription");

    const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
    const c = await company();
    await subscribe(c.id, { status: "canceled", paid_through: days(-1) });
    await refused(l.id, c.id, "no_subscription");
    await subscribe(c.id, { status: "past_due", past_due_since: days(-9) });
    await refused(l.id, c.id, "subscription_paused");

    await subscribe(c.id, { status: "past_due", past_due_since: days(-6) });
    expect(await assign(l.id, c.id)).toBe("assigned");
    const second = await company();
    await subscribe(second.id, { status: "canceled", paid_through: days(1), past_due_since: null });
    expect(await assign(l.id, second.id)).toBe("assigned");
  });

  it("stops after both reports, except to make up six", async () => {
    const c = await company();
    await subscribe(c.id, { anchor_date: new Date().toISOString().slice(0, 8) + "01" });
    const send = async (count: number, at: string) => {
      for (let i = 0; i < count; i += 1) {
        const l = await lead();
        expect(await assign(l.id, c.id)).toBe("assigned");
        deliver(l.id, c.id, at);
      }
    };
    const first = new Date(Date.now() - 2000).toISOString();
    const second = new Date(Date.now() - 1000).toISOString();
    await send(1, first);
    await send(1, second);
    // Two reports, two leads: the top-up is still open.
    expect((await shown((await lead()).id, c.id)).problem).toBeNull();
    await send(4, second);
    expect(await shown((await lead()).id, c.id)).toMatchObject({ delivered_leads: 6 });
    await refused((await lead()).id, c.id, "reports_sent");
  });

  it("allows no fourth report even when still short", async () => {
    const c = await company();
    for (let i = 3; i > 0; i -= 1) {
      const l = await lead();
      await assign(l.id, c.id);
      deliver(l.id, c.id, new Date(Date.now() - i * 1000).toISOString());
    }
    // The period holding today must hold all three.
    await subscribe(c.id, { anchor_date: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) });
    await refused((await lead()).id, c.id, "reports_sent");
  });

  it("refuses a page that is out of date", async () => {
    const [l, c] = [await lead(), await company()];
    const seen = await version(l.id);
    await reopen(l);
    await qualifyPermit(admin.client, l.permitId);
    expect(await assign(l.id, c.id, seen)).toBe("stale");
    expect(await holders(l.id)).toEqual([]);
  });
});

describe("two admins at once", () => {
  it("never gives the last spot twice", async () => {
    const [a, b, c, d] = [await company(), await company(), await company(), await company()];
    for (let round = 0; round < 3; round += 1) {
      const l = await lead();
      await assign(l.id, a.id);
      await assign(l.id, b.id);
      const seen = await version(l.id);
      const results = await Promise.all([assign(l.id, c.id, seen), assign(l.id, d.id, seen)]);
      expect(results.toSorted()).toEqual(["assigned", "lead_full"]);
      expect(await holders(l.id)).toHaveLength(3);
    }
  });

  it("stops at three when four arrive together, and once for one company", async () => {
    const four = [await company(), await company(), await company(), await company()];
    for (let round = 0; round < 3; round += 1) {
      const l = await lead();
      const seen = await version(l.id);
      const results = await Promise.all(four.map((c) => assign(l.id, c.id, seen)));
      expect(results.filter((r) => r === "assigned")).toHaveLength(3);
      expect(results.filter((r) => r === "lead_full")).toHaveLength(1);
      expect(await holders(l.id)).toHaveLength(3);

      const twice = await lead();
      const same = await Promise.all([assign(twice.id, four[0].id), assign(twice.id, four[0].id)]);
      expect(same.toSorted()).toEqual(["already_assigned", "assigned"]);
    }
  });

  it.each(["reopened", "marked incorrect", "corrected", "blocked", "moved away", "narrowed"])(
    "leaves nothing behind when the lead or company is %s meanwhile",
    async (what) => {
      for (let round = 0; round < 3; round += 1) {
        const [l, c] = [await lead(), await company()];
        const seen = await version(l.id);
        const change = {
          reopened: () => reopen(l),
          "marked incorrect": () => markIncorrect(l.id),
          corrected: () =>
            correct(l.permitId, { county_id: counties.fairfax, issuing_authority_id: fairfaxAuthority }),
          blocked: () => block(c.id),
          "moved away": () =>
            saveSettings(c.client, { p_counties: [], p_waitlist: [counties.fairfax] }),
          narrowed: () => saveSettings(c.client, { p_specialties: ["office"] }),
        }[what]!;
        await Promise.all([assign(l.id, c.id, seen), change()]);
        expect(await holders(l.id)).toEqual([]);
      }
    },
  );
});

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

describe("removing", () => {
  it("frees the spot, once", async () => {
    const [l, c] = [await lead(), await company()];
    await assign(l.id, c.id);
    const { id } = await assignment(l.id, c.id);
    expect(await remove(id)).toBe("removed");
    expect(await remove(id)).toBe("stale");
    expect(await holders(l.id)).toEqual([]);
    expect((await history(l.id)).map((e) => [e.kind, e.reason])).toEqual([
      ["assigned", ""],
      ["removed", "removed_by_admin"],
    ]);
    expect(await assign(l.id, c.id)).toBe("assigned");
  });
});

describe("an unsent assignment that stops fitting", () => {
  async function assigned() {
    const [l, c] = [await lead(), await company()];
    expect(await assign(l.id, c.id)).toBe("assigned");
    return { l, c };
  }

  it.each<[string, (x: Awaited<ReturnType<typeof assigned>>) => Promise<unknown>]>([
    ["lead_returned", ({ l }) => reopen(l)],
    ["lead_incorrect", ({ l }) => markIncorrect(l.id)],
    ["lead_returned", ({ l }) => correct(l.permitId, { address: `${next++} Other ${RUN} Road` })],
    ["company_blocked", ({ c }) => block(c.id)],
    [
      "outside_service_area",
      ({ c }) => saveSettings(c.client, { p_counties: [], p_waitlist: [counties.fairfax] }),
    ],
    ["wrong_specialty", ({ c }) => saveSettings(c.client, { p_specialties: ["office"] })],
  ])("is removed and recorded as %s", async (reason, change) => {
    const made = await assigned();
    await change(made);
    expect(await holders(made.l.id)).toEqual([]);
    expect((await history(made.l.id)).at(-1)).toMatchObject({ kind: "removed", reason });
  });

  it("stays through changes that don't matter", async () => {
    const { l, c } = await assigned();
    expect((await saveSettings(c.client, { p_specialties: ["medical"] })).data).toBe("saved");
    await subscribe(c.id, { status: "canceled", paid_through: "2000-01-01T00:00:00Z" });
    expect(await holders(l.id)).toEqual([c.id]);
  });

  it("doesn't come back when a block is lifted", async () => {
    const { l, c } = await assigned();
    await block(c.id);
    await block(c.id, false);
    expect(await holders(l.id)).toEqual([]);
  });
});

describe("a sent lead", () => {
  async function sent() {
    const [l, c] = [await lead(), await company()];
    await assign(l.id, c.id);
    deliver(l.id, c.id);
    return { l, c, copy: await assignment(l.id, c.id) };
  }

  it("keeps a copy as it was, which nothing changes", async () => {
    const { l, c, copy } = await sent();
    expect(copy.delivered).toMatchObject({
      businessName: expect.stringContaining(RUN),
      businessType: "medical_office",
      county: "Loudoun",
      contacts: [{ type: "phone", value: "703-555-0112" }],
    });
    expect(ownerUpdate("lead_assignments", { delivered: "{}" }, { id: copy.id }).error).not.toBeNull();
    expect(
      ownerWrite(`delete from public.lead_assignments where id = ${sqlText(copy.id)}`).error,
    ).not.toBeNull();
    expect(
      ownerWrite(`delete from public.leads where id = ${sqlText(l.id)}`).error,
    ).not.toBeNull();
    expect(await remove(copy.id)).toBe("delivered");

    await block(c.id);
    await saveSettings(c.client, { p_specialties: ["office"] });
    await reopen(l);
    expect((await assignment(l.id, c.id)).delivered).toEqual(copy.delivered);
  });

  it("can be reopened to fix, and goes to nobody new until qualified again", async () => {
    const { l } = await sent();
    const other = await company();
    expect(await reopen(l)).toBe("saved");
    await refused(l.id, other.id, "lead_not_qualified");
    await qualifyPermit(admin.client, l.permitId);
    expect(await assign(l.id, other.id)).toBe("assigned");
  });

  it("survives a correction that returns it to research", async () => {
    const { l, copy, c } = await sent();
    expect(await correct(l.permitId, { address: `${next++} Fixed ${RUN} Road` })).toBe("corrected");
    expect(await holders(l.id)).toEqual([c.id]);
    expect((await assignment(l.id, c.id)).delivered).toEqual(copy.delivered);
  });

  it.each(["early_watch", "not_relevant"])("can't be moved to %s", async (status) => {
    const { l } = await sent();
    await reopen(l);
    const { data, error } = await admin.client.rpc("set_research_aside", {
      p_permit_id: l.permitId,
      p_version: await version(l.id),
      p_status: status,
      p_values: { reason: "No", waitingReason: "No", recheckOn: "2099-01-01" },
    });
    expect(error).toBeNull();
    expect(data).toBe("delivered");
    expect(
      ownerUpdate("permits", { research_status: status }, { id: l.permitId }).error,
    ).not.toBeNull();
  });

  it("stays incorrect once marked so", async () => {
    const { l, c } = await sent();
    expect(await markIncorrect(l.id)).toBe("saved");
    expect(await reopen(l)).toBe("delivered");
    expect(
      ownerUpdate(
        "leads",
        { invalidated_at: null, invalidated_by: null, invalidated_reason: "" },
        { id: l.id },
      ).error,
    ).not.toBeNull();
    expect((await shown(l.id, c.id)).delivered_leads).toBe(0);
  });

  it("can be marked incorrect while back in research, and is then closed", async () => {
    const { l } = await sent();
    const first = await service.from("leads").select("qualified_at").eq("id", l.id).single();
    await reopen(l);
    expect(await markIncorrect(l.id)).toBe("saved");

    const after = await service
      .from("leads")
      .select("qualified_at, invalidated_reason")
      .eq("id", l.id)
      .single();
    expect(after.data!.invalidated_reason).toBe("Wrong business");
    // The qualification it was sent under, to within the history's own clock.
    expect(Math.abs(Date.parse(after.data!.qualified_at!) - Date.parse(first.data!.qualified_at!)))
      .toBeLessThan(1000);
    const shownAs = await service.from("permits").select("display_status").eq("id", l.permitId).single();
    expect(shownAs.data!.display_status).toBe("incorrect");
    expect(await reopen(l)).toBe("delivered");
  });

  it("leaves an unsent lead in research unmarkable", async () => {
    const l = await lead();
    await reopen(l);
    expect(await markIncorrect(l.id)).toBe("stale");
  });
});

describe("who may match", () => {
  it.each([
    ["a customer", async () => (await company()).client],
    ["a signed-out visitor", async () => anonClient()],
  ])("is not %s", async (_label, make) => {
    const [client, l, c] = [await make(), await lead(), await company()];
    await assign(l.id, c.id);
    const { id } = await assignment(l.id, c.id);
    const calls = await Promise.all([
      client.rpc("assign_lead", { p_lead_id: l.id, p_company_id: c.id, p_version: await version(l.id) }),
      client.rpc("remove_assignment", { p_assignment_id: id }),
      client.rpc("matching_companies", { p_lead_id: l.id }),
    ]);
    expect(calls.map((call) => call.error?.code)).toEqual(["42501", "42501", "42501"]);
    expect(await holders(l.id)).toEqual([c.id]);
  });

  it("gives the server key and an admin session no way around the functions", async () => {
    const [l, c] = [await lead(), await company({ subscribed: false })];
    const row = { lead_id: l.id, company_id: c.id, assigned_by: admin.userId };
    for (const client of [service, admin.client]) {
      expect((await client.from("lead_assignments").insert(row)).error?.code).toBe("42501");
    }
    const granted = await admin.client
      .from("company_subscriptions")
      .insert({ company_id: c.id, status: "active", anchor_date: "2026-01-01" });
    expect(granted.error?.code).toBe("42501");
  });
});

describe("the development subscription script", () => {
  const run = (...args: string[]) =>
    execFileSync("node", ["scripts/set-subscription.mjs", ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });

  it("gives and takes away a subscription", async () => {
    const [l, c] = [await lead(), await company({ subscribed: false })];
    run(c.email, "active");
    expect((await shown(l.id, c.id)).problem).toBeNull();
    run(c.email, "past_due");
    expect((await shown(l.id, c.id)).problem).toBeNull();
    run(c.email, "none");
    expect((await shown(l.id, c.id)).problem).toBe("no_subscription");
  });

  it("refuses any database that isn't local", () => {
    expect(() =>
      execFileSync("node", ["scripts/set-subscription.mjs", "a@test.example", "active"], {
        env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co" },
        stdio: ["ignore", "pipe", "pipe"],
      }),
    ).toThrow(/only runs against a local database/);
  });
});

describe("the database agrees with the billing rules", () => {
  it("on access", async () => {
    const c = await company();
    const at = (iso: string) => new Date(iso);
    const cases: [SubscriptionState, string][] = [
      [{ status: "active", paidThrough: null, pastDueSince: null }, "2026-05-01T12:00:00Z"],
      [{ status: "canceled", paidThrough: at("2026-05-01T12:00:00Z"), pastDueSince: null }, "2026-05-01T11:59:59Z"],
      [{ status: "canceled", paidThrough: at("2026-05-01T12:00:00Z"), pastDueSince: null }, "2026-05-01T12:00:00Z"],
      [{ status: "past_due", paidThrough: null, pastDueSince: null }, "2026-05-01T12:00:00Z"],
      // The last grace day and the day after, across the clocks changing.
      [{ status: "past_due", paidThrough: null, pastDueSince: at("2026-03-05T04:30:00Z") }, "2026-03-12T03:59:00Z"],
      [{ status: "past_due", paidThrough: null, pastDueSince: at("2026-03-05T04:30:00Z") }, "2026-03-12T04:00:00Z"],
    ];
    for (const [state, now] of cases) {
      await subscribe(c.id, {
        status: state.status as "active",
        paid_through: state.paidThrough?.toISOString() ?? null,
        past_due_since: state.pastDueSince?.toISOString() ?? null,
      });
      const inDatabase = ownerSql(
        `select private.subscription_access(${sqlText(c.id)}, ${sqlText(now)})`,
      );
      expect([state.status, now, inDatabase]).toEqual([
        state.status,
        now,
        subscriptionAccess(state, at(now)),
      ]);
    }
  });

  it("on billing periods", () => {
    const cases = ["2026-01-31", "2028-01-29", "2026-03-15", "2026-12-31"].flatMap((anchor) =>
      Array.from({ length: 80 }, (_, i) => [
        anchor,
        new Date(Date.parse(`${anchor}T03:00:00Z`) + i * 11.3 * 86_400_000).toISOString(),
      ]),
    );
    const rows = ownerSql(
      `select coalesce(p.starts_on::text || ' ' || p.next_starts_on::text, 'none')
         from (values ${cases.map(([a, n], i) => `(${i}, ${sqlText(a)}::date, ${sqlText(n)}::timestamptz)`).join(", ")})
              as c(i, anchor, now)
         left join lateral private.billing_period(c.anchor, c.now) p on true
        order by c.i`,
    ).split("\n");
    expect(rows).toEqual(
      cases.map(([anchor, now]) => {
        const period = periodContaining(anchor, new Date(now));
        return period ? `${period.startsOn} ${period.nextStartsOn}` : "none";
      }),
    );
  });
});
