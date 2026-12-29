import { z } from "zod";
import { periodDays } from "@/lib/billing/summary";
import { sentLeadSchema } from "@/lib/customer-leads/sent-lead";
import { isIneligibility, type Ineligibility } from "@/lib/matching/eligibility";
import { createClient } from "@/lib/supabase/server";
import { deliveryOf } from "./delivery";
import { dueReport } from "./due";
import { nextRunAt } from "./schedule";

async function companies(companyId?: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(
    "report_companies",
    companyId ? { p_company_id: companyId } : {},
  );
  if (error) throw new Error("Could not load the reports", { cause: error });
  return data;
}

type Company = Awaited<ReturnType<typeof companies>>[number];

const receiving = (company: Company) =>
  !company.blocked && (company.access === "active" || company.access === "grace");

const dueFor = (company: Company, now: Date) =>
  dueReport(
    {
      period:
        company.period_starts_at && company.period_ends_at
          ? periodDays(company.period_starts_at, company.period_ends_at)
          : null,
      reportsSent: company.reports_sent,
      deliveredLeads: company.delivered_leads,
    },
    now,
  );

/**
 * Companies receiving service that are due a report this period, soonest first,
 * after any with a send still to settle.
 */
export async function listDueReports(now = new Date()) {
  const supabase = await createClient();
  const [all, open] = await Promise.all([
    companies(),
    supabase.from("report_sends").select("company_id").eq("status", "sending"),
  ]);
  if (open.error) throw new Error("Could not load the reports", { cause: open.error });
  const unsettled = new Set(open.data.map((send) => send.company_id));
  const rows = all.flatMap((company) => {
    const due = receiving(company) ? dueFor(company, now) : null;
    const waiting = unsettled.has(company.company_id);
    return due || waiting ? [{ ...company, due, unsettled: waiting }] : [];
  });
  return rows.sort(
    (a, b) =>
      Number(b.unsettled) - Number(a.unsettled) ||
      (a.due?.due ?? "").localeCompare(b.due?.due ?? "") ||
      a.name.localeCompare(b.name),
  );
}

const draftSchema = z.object({
  recipientName: z.string(),
  recipientEmail: z.string(),
  intro: z.string(),
  version: z.number(),
  fingerprint: z.string(),
  items: z.array(
    z.object({
      assignmentId: z.string(),
      leadId: z.string(),
      lead: z.unknown(),
      problem: z.string().nullable(),
    }),
  ),
});

export const parseDraft = (value: unknown) => draftSchema.parse(value);

/** Every send to a company, newest first, with what the provider has said since. */
async function listSends(companyId: string) {
  const supabase = await createClient();
  const sends = await supabase
    .from("report_sends")
    .select("*")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false });
  if (sends.error) throw new Error("Could not load the reports", { cause: sends.error });
  const ids = sends.data.flatMap((s) => s.provider_message_id ?? []);
  const events = await supabase.from("email_events").select("message_id, kind").in("message_id", ids);
  if (events.error) throw new Error("Could not load the reports", { cause: events.error });
  return sends.data.map((send) => ({
    ...send,
    delivery: deliveryOf(
      events.data.filter((e) => e.message_id === send.provider_message_id).map((e) => e.kind),
    ),
  }));
}

/** One company's next report and what has been sent to it, or null when there is no such company. */
export async function getReport(companyId: string, now = new Date()) {
  const supabase = await createClient();
  const [[company], found, sends] = await Promise.all([
    companies(companyId),
    supabase.rpc("report_draft", { p_company_id: companyId }),
    listSends(companyId),
  ]);
  if (found.error) throw new Error("Could not load the report", { cause: found.error });
  if (!company || !found.data) return null;
  // Read in one go, so the fingerprint belongs to exactly what is shown.
  const draft = parseDraft(found.data);
  const leads = draft.items.map((item) => ({
    assignmentId: item.assignmentId,
    leadId: item.leadId,
    lead: sentLeadSchema.parse(item.lead),
    // A reason this screen doesn't know still holds the lead back.
    problem: (item.problem && isIneligibility(item.problem)
      ? item.problem
      : item.problem
        ? "lead_not_qualified"
        : null) as Ineligibility | null,
  }));
  const open = sends.find((send) => send.status === "sending") ?? null;
  // Signed news naming the unsettled send, which shows the service took it.
  const news = open
    ? await supabase.from("email_events").select("kind").eq("send_id", open.id).neq("kind", "failed")
    : null;
  if (news?.error) throw new Error("Could not load the report", { cause: news.error });
  return {
    accepted: Boolean(news?.data.length),
    company,
    due: dueFor(company, now),
    receiving: receiving(company),
    ready: leads.filter((item) => !item.problem),
    held: leads.filter((item) => item.problem),
    recipientName: draft.recipientName,
    recipientEmail: draft.recipientEmail,
    fingerprint: draft.fingerprint,
    intro: draft.intro,
    version: draft.version,
    open,
    history: sends.filter((send) => send.status !== "sending"),
  };
}

const failed = (error: unknown) => new Error("Could not load automatic delivery", { cause: error });

/** Whether scheduled delivery is on, how its runs went, and what was last sent to anyone. */
export async function getAutomation(now = new Date()) {
  const supabase = await createClient();
  const [setting, runs, pauses, sends] = await Promise.all([
    supabase.from("report_automation").select("enabled, updated_at, updated_by_email").single(),
    supabase
      .from("report_job_runs")
      .select("id, started_at, finished_at, enabled, report_job_results(company_id, outcome, detail)")
      .order("started_at", { ascending: false })
      .limit(20),
    supabase.from("report_pauses").select("company_id"),
    supabase
      .from("report_sends")
      .select(
        "id, company_id, number, status, created_at, sent_at, last_error, provider_message_id",
      )
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  if (setting.error) throw failed(setting.error);
  if (runs.error) throw failed(runs.error);
  if (pauses.error) throw failed(pauses.error);
  if (sends.error) throw failed(sends.error);
  const ids = sends.data.flatMap((send) => send.provider_message_id ?? []);
  const events = await supabase.from("email_events").select("message_id, kind").in("message_id", ids);
  if (events.error) throw failed(events.error);

  const last = runs.data[0] ?? null;
  const named = [
    ...(last?.report_job_results ?? []).map((result) => result.company_id),
    ...sends.data.map((send) => send.company_id),
  ];
  const names = await supabase.from("companies").select("id, name").in("id", named);
  if (names.error) throw failed(names.error);
  const nameOf = (id: string) =>
    names.data.find((company) => company.id === id)?.name ?? "A removed company";
  return {
    enabled: setting.data.enabled,
    changed: setting.data.updated_by_email
      ? { by: setting.data.updated_by_email, at: setting.data.updated_at }
      : null,
    nextRun: nextRunAt(now),
    lastRun: last?.started_at ?? null,
    // The newest run that didn't finish, or had something go wrong.
    lastBadRun:
      runs.data.find(
        (run, index) =>
          (!run.finished_at && index > 0) ||
          run.report_job_results.some((r) => r.outcome === "error" || r.outcome === "refused"),
      )?.started_at ?? null,
    // A run that finished with nothing going wrong.
    lastGoodRun:
      runs.data.find(
        (run) =>
          run.finished_at &&
          run.report_job_results.every((r) => r.outcome !== "error" && r.outcome !== "refused"),
      )?.started_at ?? null,
    results: (last?.report_job_results ?? []).map((result) => ({
      ...result,
      name: nameOf(result.company_id),
    })),
    paused: new Set(pauses.data.map((pause) => pause.company_id)),
    sends: sends.data.map((send) => ({
      ...send,
      name: nameOf(send.company_id),
      delivery: deliveryOf(
        events.data.filter((e) => e.message_id === send.provider_message_id).map((e) => e.kind),
      ),
    })),
  };
}

/** One company's pause, and the last thing the job had to say about it. */
export async function getCompanyAutomation(companyId: string) {
  const supabase = await createClient();
  const [pause, result] = await Promise.all([
    supabase.from("report_pauses").select("reason, paused_by_email, at").eq("company_id", companyId),
    supabase
      .from("report_job_results")
      .select("outcome, detail, at")
      .eq("company_id", companyId)
      .order("at", { ascending: false })
      .limit(1),
  ]);
  if (pause.error) throw failed(pause.error);
  if (result.error) throw failed(result.error);
  return { pause: pause.data[0] ?? null, last: result.data[0] ?? null };
}

/** Longest the schedule leaves between runs is 16 hours; this allows a late one. */
const OVERDUE_MS = 26 * 60 * 60 * 1000;

/** What about report delivery is waiting for an admin, as short sentences. */
export async function getDeliveryAttention(now = new Date()) {
  const supabase = await createClient();
  const [setting, runs, open] = await Promise.all([
    supabase.from("report_automation").select("enabled, updated_at").single(),
    supabase
      .from("report_job_runs")
      .select("started_at, finished_at, report_job_results(outcome)")
      .order("started_at", { ascending: false })
      .limit(2),
    supabase.from("report_sends").select("id", { count: "exact", head: true }).eq("status", "sending"),
  ]);
  if (setting.error) throw failed(setting.error);
  if (runs.error) throw failed(runs.error);
  if (open.error) throw failed(open.error);

  const problems: string[] = [];
  const count = open.count ?? 0;
  if (count) {
    problems.push(`${count} ${count === 1 ? "report is" : "reports are"} unconfirmed and holding leads.`);
  }
  if (!setting.data.enabled) return problems;
  const finished = runs.data.find((run) => run.finished_at);
  const since = new Date(finished?.started_at ?? setting.data.updated_at);
  if (now.getTime() - since.getTime() > OVERDUE_MS) {
    problems.push("Automatic delivery is on, but no run has finished in over a day.");
  }
  const results = finished?.report_job_results ?? [];
  const of = (...kinds: string[]) => results.filter((r) => kinds.includes(r.outcome)).length;
  const stopped = of("gave_up", "held");
  const broke = of("error", "refused");
  const left = of("deferred");
  if (stopped) problems.push(`The last run needs you for ${stopped} customers.`);
  if (broke) problems.push(`The last run failed for ${broke} customers.`);
  if (left) problems.push(`The last run left ${left} customers for the next one.`);
  return problems;
}
