import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { qualifiedLead, sendReport, subscribedCompany } from "../helpers/sent-lead";
import {
  anonClient,
  cleanUp,
  createAdmin,
  retirePermits,
  serviceClient,
} from "../helpers/supabase";

const RUN = `CO-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let mine: Awaited<ReturnType<typeof subscribedCompany>>;
let other: Awaited<ReturnType<typeof subscribedCompany>>;
let first: string;
let second: string;
let next = 0;

const lead = () => {
  const n = next++;
  return qualifiedLead(admin, `${RUN}-${n}`, `${RUN} Clinic ${n}`);
};

beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
  mine = await subscribedCompany(`${RUN} Mine`, users);
  other = await subscribedCompany(`${RUN} Other`, users);
  first = await sendReport(admin, [(await lead()).id, (await lead()).id], mine.id, "Hello Dana");
  second = await sendReport(admin, [(await lead()).id], mine.id);
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

describe("a customer's reports", () => {
  it("lists what was sent, newest first, numbered within the period", async () => {
    const { data, error } = await mine.client.rpc("my_reports");
    expect(error).toBeNull();
    expect(data!.map((r) => [r.id, r.number, r.assignment_ids.length, r.period_leads])).toEqual([
      [second, 2, 1, 3],
      [first, 1, 2, 3],
    ]);
    expect(data![1].intro).toBe("Hello Dana");
  });

  it("names leads the customer can open", async () => {
    const reports = (await mine.client.rpc("my_reports")).data!;
    const leads = (await mine.client.rpc("my_leads")).data!.map((l) => l.id);
    expect(reports.flatMap((r) => r.assignment_ids).sort()).toEqual(leads.sort());
  });

  it("carries no address, provider id or admin detail", async () => {
    const [report] = (await mine.client.rpc("my_reports")).data!;
    expect(Object.keys(report).sort()).toEqual([
      "assignment_ids",
      "email_problem",
      "id",
      "intro",
      "link_key",
      "number",
      "period_leads",
      "period_next_starts_on",
      "period_starts_on",
      "prepared_at",
      "sent_at",
    ]);
  });

  it("shows nothing to another company, a visitor or the send records", async () => {
    expect((await other.client.rpc("my_reports")).data).toEqual([]);
    expect((await anonClient().rpc("my_reports")).error?.code).toBe("42501");
    expect((await anonClient().rpc("my_overview")).error?.code).toBe("42501");
    expect((await mine.client.from("report_sends").select("id")).data).toEqual([]);
  });
});

describe("a customer's overview", () => {
  it("counts their own period only", async () => {
    const own = (await mine.client.rpc("my_overview")).data!;
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({
      access: "active",
      status: "active",
      cancel_at: null,
      reports_sent: 2,
      delivered_leads: 3,
    });
    expect((await other.client.rpc("my_overview")).data![0]).toMatchObject({
      reports_sent: 0,
      delivered_leads: 0,
    });
  });

  it("lets a user change their own name and no one else's", async () => {
    await mine.client.from("users").update({ name: "New Name" }).eq("id", mine.userId);
    await mine.client.from("users").update({ name: "Intruder" }).eq("id", other.userId);
    const names = await serviceClient()
      .from("users")
      .select("id, name")
      .in("id", [mine.userId, other.userId]);
    expect(Object.fromEntries(names.data!.map((u) => [u.id, u.name]))).toEqual({
      [mine.userId]: "New Name",
      [other.userId]: "Dana Owner",
    });
  });
});
