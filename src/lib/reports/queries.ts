import { z } from "zod";
import { periodDays } from "@/lib/billing/summary";
import { sentLeadSchema } from "@/lib/customer-leads/sent-lead";
import { isIneligibility, type Ineligibility } from "@/lib/matching/eligibility";
import { createClient } from "@/lib/supabase/server";
import { deliveryOf } from "./delivery";
import { dueReport } from "./due";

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
