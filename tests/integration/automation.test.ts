import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/cron/reports/route";
import { addDays, dayOf, startOfDay } from "@/lib/dates";
import { emailSettings } from "@/lib/resend/rules";
import { runReportJob } from "@/lib/reports/job";
import { supabaseEnv } from "@/lib/supabase/env";
import type { Database } from "@/types/database";
import { ownerSql, ownerUpdate, ownerWrite, sqlText } from "../helpers/database";
import { fakeResend, prove, SENDING_SECRET, signed, WEBHOOK_SECRET } from "../helpers/fake-resend";
import { leadVersion, qualifiedLead, subscribedCompany } from "../helpers/sent-lead";
import {
  anonClient,
  cleanUp,
  createAdmin,
  retirePermits,
  serviceClient,
  unsubscribe,
} from "../helpers/supabase";

const service = serviceClient();
const RUN = `AUTO-${Date.now()}`;
const PORT = 3198;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let mail: Awaited<ReturnType<typeof fakeResend>>;
let next = 0;

beforeAll(async () => {
  mail = await fakeResend(PORT);
  admin = await createAdmin();
  users.push(admin.userId);
  for (const set of [
    await service.rpc("set_sending_secret", { p_secret: SENDING_SECRET }),
    await service.rpc("set_email_webhook_secret", { p_secret: WEBHOOK_SECRET }),
  ]) {
    if (set.error) throw set.error;
  }
});

afterAll(async () => {
  await turn(false);
  await mail.close();
  await retirePermits(RUN);
  await cleanUp(users);
});

const company = () => subscribedCompany(`${RUN} Co ${next++}`, users);
type Company = Awaited<ReturnType<typeof company>>;
const lead = () => qualifiedLead(admin, `${RUN}-${next}`, `${RUN} Practice ${next++}`);

async function assign(leadId: string, companyId: string) {
  const { data } = await admin.client.rpc("assign_lead", {
    p_lead_id: leadId,
    p_company_id: companyId,
    p_version: await leadVersion(leadId),
  });
  expect(data).toBe("assigned");
}

async function waiting(count = 1) {
  const c = await company();
  const leads = [];
  for (let i = 0; i < count; i += 1) {
    const one = await lead();
    await assign(one.id, c.id);
    leads.push(one);
  }
  return { c, leads };
}

async function turn(enabled: boolean) {
  const { error } = await admin.client.rpc("set_report_automation", {
    p_enabled: enabled,
    p_reason: "Test",
  });
  if (error) throw error;
}

const settings = emailSettings({
  RESEND_API_KEY: "re_test_stand_in",
  EMAIL_FROM: "SiteSignal <reports@test.example>",
  REPORT_SENDING_SECRET: SENDING_SECRET,
  RESEND_BASE_URL: `http://127.0.0.1:${PORT}`,
})!;

/** The job as the scheduler runs it: no signed-in user, for these companies only. */
function run(
  companies: Company[],
  now?: Date,
  more: { budgetMs?: number; alertTo?: string } = {},
) {
  const { url, publishableKey } = supabaseEnv();
  return runReportJob({
    database: createClient<Database>(url, publishableKey, { auth: { persistSession: false } }),
    settings,
    appUrl: "https://app.test.example",
    // Late enough in any period that both reports are due.
    now: () => now ?? new Date(Date.now() + 90 * 86_400_000),
    wait: async () => {},
    only: new Set(companies.map((c) => c.id)),
    ...more,
  });
}

const outcomes = async (companies: Company[], now?: Date) =>
  (await run(companies, now)).outcomes.map((o) => o.outcome);

const sends = async (companyId: string) =>
  (
    await service
      .from("report_sends")
      .select("*")
      .eq("company_id", companyId)
      .order("created_at")
  ).data!;

const emails = (c: Company) => mail.deliveredTo(c.email);

/** Earlier sends become yesterday's, so the once-a-day rule is out of the way. */
const nextDay = (companyId: string) => {
  const done = ownerWrite(
    `alter table public.report_sends disable trigger user;
     update public.report_sends set sent_at = sent_at - interval '2 days'
      where company_id = ${sqlText(companyId)};
     alter table public.report_sends enable trigger user`,
  );
  expect(done.error).toBeNull();
};

describe("automatic delivery", () => {
  it("is off until an admin turns it on", async () => {
    const { c } = await waiting();
    await turn(false);
    const result = await run([c]);
    expect(result).toMatchObject({ result: "ran", enabled: false, outcomes: [] });
    expect(await sends(c.id)).toEqual([]);
    expect(emails(c)).toEqual([]);
  });

  it("sends a due report once, with a link the customer can follow", async () => {
    const { c, leads } = await waiting(2);
    const unassigned = await lead();
    await turn(true);

    expect(await outcomes([c])).toEqual(["sent"]);
    expect(await outcomes([c])).toEqual([]);

    const [send, ...more] = await sends(c.id);
    expect(more).toEqual([]);
    expect(send).toMatchObject({
      status: "sent",
      number: 1,
      lead_count: 2,
      created_by: null,
      created_by_email: "Automatic delivery",
    });
    expect(emails(c)).toHaveLength(1);
    const body = JSON.parse(emails(c)[0].body) as { html: string; text: string };
    for (const one of leads) expect(body.text).toContain(one.name);
    expect(body.text).not.toContain(unassigned.name);
    expect(body.text).toContain(`https://app.test.example/reports/${send.link_key}`);
    expect(body.html).toContain(`https://app.test.example/reports/${send.link_key}`);

    const { data } = await c.client.rpc("my_reports");
    expect(data).toMatchObject([{ id: send.id, link_key: send.link_key, email_problem: false }]);
    expect(data![0].prepared_at).toBeTruthy();
    expect(data![0].assignment_ids).toHaveLength(2);
  });

  it("waits for the due day", async () => {
    const { c } = await waiting();
    await turn(true);
    const periods = await service.from("billing_periods").select("starts_at").eq("company_id", c.id);
    const first = startOfDay(addDays(dayOf(new Date(periods.data![0].starts_at)), 1));
    expect(await outcomes([c], first)).toEqual([]);
    expect(await sends(c.id)).toEqual([]);
  });

  it("sends the second report another day, with only the new leads", async () => {
    const { c } = await waiting();
    await turn(true);
    expect(await outcomes([c])).toEqual(["sent"]);
    const second = await lead();
    await assign(second.id, c.id);
    // Not two on one day.
    expect(await outcomes([c])).toEqual([]);
    nextDay(c.id);
    expect(await outcomes([c])).toEqual(["sent"]);
    const [, latest] = await sends(c.id);
    expect(latest).toMatchObject({ number: 2, lead_count: 1 });
  });

  it("says why nothing was sent, and leaves lapsed and blocked companies alone", async () => {
    const empty = await company();
    const lapsed = await waiting();
    await unsubscribe(lapsed.c.id);
    const blocked = await waiting();
    ownerUpdate("companies", { blocked_at: new Date().toISOString() }, { id: blocked.c.id });
    await turn(true);
    expect(await outcomes([empty, lapsed.c, blocked.c])).toEqual(["nothing"]);
    for (const c of [empty, lapsed.c, blocked.c]) expect(emails(c)).toEqual([]);
  });

  it("leaves out a lead that stopped qualifying", async () => {
    const { c, leads } = await waiting(2);
    const wrong = await admin.client.rpc("mark_lead_incorrect", {
      p_lead_id: leads[0].id,
      p_version: await leadVersion(leads[0].id),
      p_reason: "Test",
    });
    expect(wrong.error).toBeNull();
    await turn(true);
    expect(await outcomes([c])).toEqual(["sent"]);
    const body = emails(c)[0].body;
    expect(body).toContain(leads[1].name);
    expect(body).not.toContain(leads[0].name);
  });

  it("skips a paused company until it is resumed", async () => {
    const { c } = await waiting();
    await turn(true);
    const pause = (p_paused: boolean) =>
      admin.client.rpc("set_report_pause", { p_company_id: c.id, p_paused, p_reason: "Holiday" });
    expect((await pause(true)).data).toBe("saved");
    expect((await pause(true)).data).toBe("unchanged");
    expect(await outcomes([c])).toEqual([]);
    expect((await pause(false)).data).toBe("saved");
    expect(await outcomes([c])).toEqual(["sent"]);
    const { data } = await service
      .from("report_automation_events")
      .select("kind, reason, actor_email")
      .eq("company_id", c.id)
      .order("id");
    expect(data).toMatchObject([{ kind: "paused" }, { kind: "resumed" }]);
    expect(data![0].actor_email).toBe(admin.email);
    expect(
      ownerWrite(`delete from public.report_automation_events where company_id = ${sqlText(c.id)}`)
        .error,
    ).not.toBeNull();
  });

  it("tries an unconfirmed email again with the same key, so it arrives once", async () => {
    const { c } = await waiting();
    await turn(true);
    mail.next("lost");
    expect(await outcomes([c])).toEqual(["sent"]);
    expect(await sends(c.id)).toMatchObject([{ status: "sent", attempts: 2 }]);
    expect(emails(c)).toHaveLength(1);
  });

  it("gives up for the run, and finishes the same send on a later one", async () => {
    const { c } = await waiting();
    await turn(true);
    mail.next("lost");
    mail.next("lost");
    mail.next("lost");
    expect(await outcomes([c])).toEqual(["unconfirmed"]);
    // Nothing is called sent on the strength of an error.
    expect(await sends(c.id)).toMatchObject([{ status: "sending", attempts: 3, sent_at: null }]);
    expect((await c.client.rpc("my_reports")).data).toEqual([]);
    expect(await outcomes([c])).toEqual(["sent"]);
    expect(await sends(c.id)).toMatchObject([{ status: "sent" }]);
    expect(emails(c)).toHaveLength(1);
  });

  it("stops after repeated refusals until an admin allows another try", async () => {
    const { c } = await waiting();
    await turn(true);
    for (let i = 0; i < 3; i += 1) {
      mail.next("reject");
      expect(await outcomes([c])).toEqual(["refused"]);
    }
    expect(await outcomes([c])).toEqual(["gave_up"]);
    expect((await sends(c.id)).map((s) => s.status)).toEqual(["failed", "failed", "failed"]);
    expect(emails(c)).toEqual([]);
    expect((await admin.client.rpc("allow_report_retry", { p_company_id: c.id })).data).toBe(
      "saved",
    );
    expect(await outcomes([c])).toEqual(["sent"]);
    expect(emails(c)).toHaveLength(1);
  });

  it("sends once when two runs overlap", async () => {
    const { c } = await waiting();
    await turn(true);
    const both = await Promise.all([run([c]), run([c])]);
    expect(both.flatMap((r) => r.outcomes.map((o) => o.outcome))).toEqual(["sent"]);
    expect(await sends(c.id)).toHaveLength(1);
    expect(emails(c)).toHaveLength(1);
  });

  it("shows the customer that an email didn't arrive", async () => {
    const { c } = await waiting();
    await turn(true);
    await run([c]);
    const [send] = await sends(c.id);
    const payload = JSON.stringify({
      type: "email.bounced",
      created_at: new Date().toISOString(),
      data: { email_id: send.provider_message_id, bounce: { message: "Mailbox full" } },
    });
    const headers = signed(payload);
    for (let i = 0; i < 2; i += 1) {
      await anonClient().rpc("receive_email_event", {
        p_event_id: headers["svix-id"],
        p_timestamp: headers["svix-timestamp"],
        p_signature: headers["svix-signature"],
        p_payload: payload,
      });
    }
    expect((await c.client.rpc("my_reports")).data).toMatchObject([{ email_problem: true }]);
    expect(await outcomes([c])).toEqual([]);
  });
});

describe("when a run can't get through everyone", () => {
  it("says whom it left, takes them first next time, and tells the operator", async () => {
    const first = await waiting();
    const second = await waiting();
    await turn(true);
    const both = [first.c, second.c];
    const operator = `ops-${RUN.toLowerCase()}@test.example`;

    const none = await run(both, undefined, { budgetMs: -1, alertTo: operator });
    expect(none.outcomes.map((o) => o.outcome)).toEqual(["deferred", "deferred"]);
    expect(none.deferred).toBe(2);
    const [alert, ...more] = mail.deliveredTo(operator);
    expect(more).toEqual([]);
    expect(alert.body).toContain("Left for next run: 2");
    for (const c of both) {
      expect(alert.body).not.toContain(c.name);
      expect(alert.body).not.toContain(c.email);
    }

    // With nothing to send, a company is looked at and noted on every run.
    const seen = await company();
    const unseen = await company();
    await run([seen]);
    const order = await run([seen, unseen], undefined, { budgetMs: -1 });
    expect(order.outcomes.map((o) => o.companyId)).toEqual([unseen.id, seen.id]);
  });
});

describe("who can use it", () => {
  const now = () => Math.floor(Date.now() / 1000);

  it("believes the job only with a current signature", async () => {
    const at = now();
    for (const [p_at, p_proof] of [
      [at, "0".repeat(64)],
      [at, prove(`job.draft.${at}`)],
      [at - 900, prove(`job.start.${at - 900}`)],
    ] as const) {
      const started = await anonClient().rpc("job_start", { p_at, p_proof });
      expect(started.error?.code).toBe("42501");
    }
    const c = await company();
    expect((await c.client.rpc("job_start", { p_at: at, p_proof: "x" })).error?.code).toBe("42501");
  });

  it("refuses every job function without the right signature, changing nothing", async () => {
    const { c } = await waiting();
    const id = crypto.randomUUID();
    const wrong = { p_at: now(), p_proof: "0".repeat(64) };
    const visitor = anonClient();
    for (const attempt of [
      await visitor.rpc("job_start", wrong),
      await visitor.rpc("job_draft", { p_company_id: c.id, ...wrong }),
      await visitor.rpc("job_begin", {
        p_company_id: c.id,
        p_number: 1,
        p_fingerprint: "x",
        p_subject: "x",
        p_html: "x",
        p_text: "x",
        ...wrong,
      }),
      await visitor.rpc("job_claim", {
        p_send_id: id,
        p_proof: wrong.p_proof,
        p_at: wrong.p_at,
        p_job_proof: wrong.p_proof,
      }),
      await visitor.rpc("job_accepted", {
        p_send_id: id,
        p_message_id: "x",
        p_proof: wrong.p_proof,
        p_at: wrong.p_at,
        p_job_proof: wrong.p_proof,
      }),
      await visitor.rpc("job_failed", {
        p_send_id: id,
        p_error: "x",
        p_rejected: true,
        p_proof: wrong.p_proof,
        p_at: wrong.p_at,
        p_job_proof: wrong.p_proof,
      }),
      await visitor.rpc("job_note", {
        p_run_id: id,
        p_company_id: c.id,
        p_outcome: "sent",
        p_detail: "",
        ...wrong,
      }),
    ]) {
      expect(attempt.error?.code).toBe("42501");
    }
    expect(await sends(c.id)).toEqual([]);
  });

  it("sends only the email that was signed, and nothing sent by an admin", async () => {
    const { c } = await waiting();
    await turn(true);
    const at = now();
    const draft = (await admin.client.rpc("report_draft", { p_company_id: c.id })).data as {
      fingerprint: string;
    };
    const begun = await anonClient().rpc("job_begin", {
      p_company_id: c.id,
      p_number: 1,
      p_fingerprint: draft.fingerprint,
      p_subject: "Changed",
      p_html: "Changed",
      p_text: "Changed",
      p_at: at,
      p_proof: prove(`job.begin.${c.id}.1.${draft.fingerprint}.${"0".repeat(32)}.${at}`),
    });
    expect(begun.error?.code).toBe("42501");

    const mine = await admin.client.rpc("begin_report_send", {
      p_company_id: c.id,
      p_fingerprint: draft.fingerprint,
      p_subject: "Leads",
      p_html: "Leads",
      p_text: "Leads",
    });
    const id = (mine.data as { id: string }).id;
    const claimed = await anonClient().rpc("job_claim", claim(id, now()));
    expect(claimed.data).toEqual({ result: "gone" });
    expect(await outcomes([c])).toEqual([]);
  });

  const claim = (id: string, at: number) => ({
    p_send_id: id,
    p_proof: prove(`claim.${id}`),
    p_at: at,
    p_job_proof: prove(`job.claim.${id}.${at}`),
  });

  it("refuses a signature once it is old, and one moved to other words", async () => {
    const id = crypto.randomUUID();
    // Signed correctly, ten minutes ago: a copy of an earlier call.
    const replayed = await anonClient().rpc("job_claim", claim(id, now() - 600));
    expect(replayed.error?.code).toBe("42501");

    const at = now();
    const c = await company();
    const noted = await anonClient().rpc("job_note", {
      p_run_id: id,
      p_company_id: c.id,
      p_outcome: "sent",
      p_detail: "Changed on the way",
      p_at: at,
      p_proof: prove(`job.note.${id}.${at}`),
    });
    expect(noted.error?.code).toBe("42501");
  });

  it("gives the job nothing about a company that it doesn't need to decide", async () => {
    const c = await company();
    await turn(true);
    ownerSql("update public.report_job_runs set finished_at = now() where finished_at is null");
    const at = now();
    const started = await anonClient().rpc("job_start", { p_at: at, p_proof: prove(`job.start.${at}`) });
    const plan = started.data as { runId: string; companies: Record<string, unknown>[] };
    const mine = plan.companies.find((row) => row.company_id === c.id)!;
    for (const key of ["name", "recipient_name", "recipient_email"]) expect(mine).not.toHaveProperty(key);
    ownerSql("update public.report_job_runs set finished_at = now() where finished_at is null");
  });

  it("is controlled by admins alone", async () => {
    const c = await company();
    for (const client of [anonClient(), c.client]) {
      for (const attempt of [
        await client.rpc("set_report_automation", { p_enabled: true, p_reason: "Test" }),
        await client.rpc("set_report_pause", {
          p_company_id: c.id,
          p_paused: true,
          p_reason: "Test",
        }),
        await client.rpc("allow_report_retry", { p_company_id: c.id }),
      ]) {
        expect(attempt.error?.code).toBe("42501");
      }
    }
    const blank = await admin.client.rpc("set_report_automation", {
      p_enabled: true,
      p_reason: " ",
    });
    expect(blank.error?.code).toBe("23514");
  });

  it("never shows one company another's report", async () => {
    const a = await waiting();
    const b = await company();
    await turn(true);
    await run([a.c]);
    expect((await b.client.rpc("my_reports")).data).toEqual([]);
    expect((await b.client.from("report_job_results").select("*")).data).toEqual([]);
    expect((await anonClient().rpc("my_reports")).error).not.toBeNull();
  });

  it("answers the scheduler's address only with the scheduler's secret", async () => {
    await turn(false);
    const call = (authorization?: string) =>
      GET(
        new Request("http://localhost/api/cron/reports", {
          headers: authorization ? { authorization } : {},
        }),
      );
    const before = { ...process.env };
    try {
      delete process.env.CRON_SECRET;
      expect((await call("Bearer anything")).status).toBe(503);
      Object.assign(process.env, {
        CRON_SECRET: "a scheduler secret used only by tests",
        RESEND_API_KEY: "re_test_stand_in",
        EMAIL_FROM: "SiteSignal <reports@test.example>",
        REPORT_SENDING_SECRET: SENDING_SECRET,
        RESEND_BASE_URL: `http://127.0.0.1:${PORT}`,
      });
      expect((await call()).status).toBe(401);
      expect((await call("Bearer wrong")).status).toBe(401);
      ownerSql("update public.report_job_runs set finished_at = now() where finished_at is null");
      const answer = await call("Bearer a scheduler secret used only by tests");
      expect(answer.status).toBe(200);
      expect(await answer.json()).toMatchObject({ result: "ran", enabled: false, counts: {} });
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
      Object.assign(process.env, before);
    }
  });
});
