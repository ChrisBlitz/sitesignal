import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { periodDays } from "@/lib/billing/summary";
import { sentLeadSchema } from "@/lib/customer-leads/sent-lead";
import { dayOf } from "@/lib/dates";
import { mayEmail, type EmailSettings } from "@/lib/resend/rules";
import { sendEmail } from "@/lib/resend/send";
import { dueReport } from "./due";
import { renderReportEmail, reportLink } from "./email";
import { OUTCOMES } from "./outcomes";
import { parseDraft } from "./queries";
import { deliver, prove, type JobDatabase, type SendResult } from "./sending";

/*
 * Sends the reports that are due, with nobody signed in. It decides only when to
 * send; what may be sent is decided by the same database functions an admin's
 * send goes through. Running it again, or twice at once, sends nothing twice.
 */

/** Refusals by the provider before the job leaves a report to an admin. */
export const MAX_REFUSALS = 3;
/** Waits between attempts at one email within a run. */
const BACKOFF_MS = [1_000, 4_000];
/** No new company is started after this, so a run finishes within its limit. */
const BUDGET_MS = 40_000;
/** Outcomes an admin should hear about without having to look. */
const NEEDS_ATTENTION: Outcome[] = ["unconfirmed", "refused", "gave_up", "held", "error", "deferred"];

export type Outcome =
  | "sent"
  | "unconfirmed"
  | "refused"
  | "nothing"
  | "not_allowed"
  | "gave_up"
  | "held"
  | "error"
  | "deferred";

export interface JobResult {
  result: "ran" | "busy";
  enabled: boolean;
  outcomes: { companyId: string; outcome: Outcome }[];
  /** Companies left for the next run because this one ran out of time. */
  deferred: number;
}

const startSchema = z.object({
  result: z.enum(["started", "busy"]),
  runId: z.uuid().optional(),
  enabled: z.boolean().optional(),
  companies: z
    .array(
      z.object({
        company_id: z.uuid(),
        period_starts_at: z.string().nullable(),
        period_ends_at: z.string().nullable(),
        access: z.string(),
        blocked: z.boolean(),
        reports_sent: z.number(),
        delivered_leads: z.number(),
        refusals: z.number(),
        sentToday: z.boolean(),
      }),
    )
    .optional(),
  retries: z.array(z.object({ sendId: z.uuid(), companyId: z.uuid() })).optional(),
});

type Company = NonNullable<z.infer<typeof startSchema>["companies"]>[number];

export interface JobOptions {
  database: JobDatabase;
  settings: EmailSettings;
  appUrl: string | undefined;
  now?: () => Date;
  wait?: (ms: number) => Promise<unknown>;
  budgetMs?: number;
  /** Where to say that a run needs a look. Counts only, never a customer's details. */
  alertTo?: string;
  /** Narrows a run to these companies. It can't widen one. */
  only?: ReadonlySet<string>;
}

/** The email that is due, and its number, or null when nothing is. */
function dueNow(company: Company, now: Date) {
  if (company.blocked || (company.access !== "active" && company.access !== "grace")) return null;
  if (!company.period_starts_at || !company.period_ends_at) return null;
  const due = dueReport(
    {
      period: periodDays(company.period_starts_at, company.period_ends_at),
      reportsSent: company.reports_sent,
      deliveredLeads: company.delivered_leads,
    },
    now,
  );
  if (!due || due.due > dayOf(now) || company.sentToday) return null;
  return { number: company.reports_sent + 1 };
}

export async function runReportJob(options: JobOptions): Promise<JobResult> {
  const { database, settings, only } = options;
  const now = options.now ?? (() => new Date());
  const wait = options.wait ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const startedAt = Date.now();
  // The database checks the time against its own clock.
  const stamp = () => Math.floor(Date.now() / 1000);
  const sign = (action: string) => {
    const at = stamp();
    return { p_at: at, p_proof: prove(settings, `job.${action}.${at}`) };
  };

  const started = await database.rpc("job_start", sign("start"));
  if (started.error) throw new Error("Could not start the report job", { cause: started.error });
  const plan = startSchema.parse(started.data);
  if (plan.result === "busy" || !plan.runId) {
    return { result: "busy", enabled: false, outcomes: [], deferred: 0 };
  }
  const runId = plan.runId;
  const outcomes: JobResult["outcomes"] = [];
  let deferred = 0;

  const note = async (companyId: string | null, outcome: Outcome, detail = "") => {
    const about = `${companyId ?? ""}.${outcome}.${createHash("md5").update(detail).digest("hex")}`;
    const { error } = await database.rpc("job_note", {
      p_run_id: runId,
      p_company_id: companyId as string,
      p_outcome: outcome,
      p_detail: detail,
      ...sign(`note.${runId}.${about}`),
    });
    if (error) throw new Error("Could not record the run", { cause: error });
    if (companyId) outcomes.push({ companyId, outcome });
  };

  /** Attempts with the same key, so more than one can't deliver more than one. */
  async function attempt(companyId: string, sendId: string) {
    let result: SendResult = await deliver(sendId, settings, database);
    for (const pause of BACKOFF_MS) {
      if (!("error" in result) || result.kind !== "unconfirmed") break;
      // A slow email service mustn't carry the run past the host's limit.
      if (Date.now() - startedAt > BUDGET_MS) break;
      await wait(pause);
      result = await deliver(sendId, settings, database);
    }
    if (!("error" in result)) return note(companyId, "sent");
    if (result.kind === "refused") return note(companyId, "refused", result.error);
    if (result.kind === "unconfirmed") return note(companyId, "unconfirmed", result.error);
    if (result.kind) return note(companyId, "held", result.error);
    return note(companyId, "error", result.error);
  }

  async function prepare(company: Company) {
    const id = company.company_id;
    const due = dueNow(company, now());
    if (!due) return;
    if (company.refusals >= MAX_REFUSALS) {
      return note(id, "gave_up", "Refused too many times. An admin has to look at it.");
    }
    const found = await database.rpc("job_draft", { p_company_id: id, ...sign(`draft.${id}`) });
    if (found.error || !found.data) return note(id, "error", "The report couldn't be read.");
    const draft = parseDraft(found.data);
    const items = draft.items.filter((item) => !item.problem);
    if (!items.length) {
      const held = draft.items.length;
      return note(
        id,
        "nothing",
        held ? `${held} assigned leads are held back.` : "No lead is assigned and waiting.",
      );
    }
    if (!mayEmail(settings, draft.recipientEmail)) {
      return note(id, "not_allowed", "This system may not email that address.");
    }
    const email = renderReportEmail({
      recipientName: draft.recipientName,
      intro: draft.intro || null,
      leads: items.map((item) => sentLeadSchema.parse(item.lead)),
      link: reportLink(options.appUrl, draft.fingerprint),
    });
    const at = stamp();
    const md5 = (value: string) => createHash("md5").update(value).digest("hex");
    const content = md5(md5(email.subject) + md5(email.html) + md5(email.text));
    const begun = await database.rpc("job_begin", {
      p_company_id: id,
      p_number: due.number,
      p_fingerprint: draft.fingerprint,
      p_subject: email.subject,
      p_html: email.html,
      p_text: email.text,
      p_at: at,
      p_proof: prove(
        settings,
        `job.begin.${id}.${due.number}.${draft.fingerprint}.${content}.${at}`,
      ),
    });
    if (begun.error) return note(id, "error", "The report couldn't be written down.");
    const answer = begun.data as { result: string; id?: string };
    if (answer.result === "started" && answer.id) return attempt(id, answer.id);
    if (answer.result === "no_recipient") {
      return note(id, "error", "The company has no email address.");
    }
    // Something else got there first, or changed. The next run looks again.
  }

  const work = [
    ...(plan.retries ?? []).map((retry) => ({
      companyId: retry.companyId,
      run: () => attempt(retry.companyId, retry.sendId),
    })),
    ...(plan.companies ?? []).map((company) => ({
      companyId: company.company_id,
      run: () => prepare(company),
    })),
  ].filter((item) => !only || only.has(item.companyId));

  for (const item of work) {
    if (Date.now() - startedAt > (options.budgetMs ?? BUDGET_MS)) {
      deferred += 1;
      await note(item.companyId, "deferred", "The run ran out of time. The next one looks first.");
      continue;
    }
    try {
      await item.run();
    } catch (error) {
      console.error("Report job failed for a company", item.companyId, error);
      await note(item.companyId, "error", "Something went wrong. It will be looked at again.");
    }
  }
  await note(null, "sent");
  await alert(options, runId, outcomes);
  return { result: "ran", enabled: Boolean(plan.enabled), outcomes, deferred };
}

/** An email to the operator. Failing to send it never fails the run. */
async function alert(
  { settings, alertTo, appUrl }: JobOptions,
  runId: string,
  outcomes: JobResult["outcomes"],
) {
  const to = alertTo?.trim();
  if (!to || !mayEmail(settings, to)) return;
  const lines = NEEDS_ATTENTION.flatMap((kind) => {
    const count = outcomes.filter((o) => o.outcome === kind).length;
    return count ? [`${OUTCOMES[kind].label}: ${count}`] : [];
  });
  if (!lines.length) return;
  const where = appUrl ? `${appUrl.replace(/\/$/, "")}/admin/reports` : "the Reports screen";
  const text = [`A scheduled report run needs a look.`, ...lines, `See ${where}.`].join("\n");
  const sent = await sendEmail(
    settings,
    { to, subject: "Report delivery needs a look", html: `<pre>${text}</pre>`, text },
    `alert-${runId}`,
    "job_alert",
  );
  if (sent.kind !== "accepted") console.error("Report alert not sent", sent.error);
}
