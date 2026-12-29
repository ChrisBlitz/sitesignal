import { receivesService, type Access } from "@/lib/billing/subscription";
import { periodDays } from "@/lib/billing/summary";
import { sentLeadSchema } from "@/lib/customer-leads/sent-lead";
import { dayOf, formatDay, addDays, type Day } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { nextReport } from "./next";

export const formatRange = (from: Day, to: Day) => `${formatDay(from)} – ${formatDay(to)}`;

export const dateOf = (instant: string) => formatDay(dayOf(new Date(instant)));

/** The signed-in company's subscription, current period and next report. */
export async function getMySubscription(blocked: boolean, now = new Date()) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_overview").maybeSingle();
  if (error) throw new Error("Could not load your account", { cause: error });
  const access = (data?.access ?? "none") as Access;
  const serving = receivesService(access);
  const period =
    data?.period_starts_at && data.period_ends_at
      ? periodDays(data.period_starts_at, data.period_ends_at)
      : null;
  const cancelAt = data?.cancel_at ? new Date(data.cancel_at) : null;
  // Running, or stopped only for want of payment.
  const live = data?.status === "active" || data?.status === "past_due";
  return {
    access,
    live,
    period: access === "none" ? null : period,
    delivered: data?.delivered_leads ?? 0,
    cancelDay: live && cancelAt ? dayOf(cancelAt) : null,
    renews: live && !cancelAt && period ? period.nextStartsOn : null,
    card: data?.card_last4
      ? {
          brand: data.card_brand ?? "card",
          last4: data.card_last4,
          expMonth: data.card_exp_month,
          expYear: data.card_exp_year,
        }
      : null,
    next:
      serving && !blocked && period
        ? nextReport(
            {
              period,
              reportsSent: data?.reports_sent ?? 0,
              deliveredLeads: data?.delivered_leads ?? 0,
              endsAt: cancelAt,
            },
            now,
          )
        : null,
  };
}

/** Every report sent to this company, newest first. */
export async function listMyReports() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_reports");
  if (error) throw new Error("Could not load your reports", { cause: error });
  return data.map((report) => ({
    id: report.id,
    sentAt: report.sent_at,
    name: report.number > 2 ? "Top-up report" : `Report ${report.number}`,
    startsOn: report.period_starts_on,
    lastDay: addDays(report.period_next_starts_on, -1),
    intro: report.intro,
    assignmentIds: report.assignment_ids,
    periodLeads: report.period_leads,
    preparedAt: report.prepared_at,
    /** The email service said it couldn't deliver this one's email. */
    emailProblem: report.email_problem,
    linkKey: report.link_key,
  }));
}

/**
 * One report with its leads as they were sent, or null when it isn't this
 * company's. It is found by its id, or by the key its email links to.
 */
export async function getMyReport(id: string) {
  const report = (await listMyReports()).find((r) => r.id === id || r.linkKey === id);
  if (!report) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("my_leads")
    .select("id, incorrect, dispute_outcome, lead")
    .in("id", report.assignmentIds);
  if (error) throw new Error("Could not load your report", { cause: error });
  const leads = report.assignmentIds.flatMap((assignmentId) => {
    const found = data.find((row) => row.id === assignmentId);
    return found
      ? [
          {
            id: assignmentId,
            incorrect: found.incorrect,
            disputed: found.dispute_outcome === "confirmed",
            lead: sentLeadSchema.parse(found.lead),
          },
        ]
      : [];
  });
  return { ...report, leads };
}

/** How far this company has got with the leads it was sent. */
export async function getOutreachCounts() {
  const supabase = await createClient();
  const count = () => supabase.rpc("my_leads", undefined, { count: "exact", head: true });
  const results = await Promise.all([
    count(),
    count().neq("status", "not_contacted"),
    count().in("status", ["interested", "quote_requested"]),
    count().eq("status", "won"),
    // Still to be called: nothing found wrong with it.
    count()
      .eq("status", "not_contacted")
      .eq("incorrect", false)
      .or("dispute_outcome.is.null,dispute_outcome.neq.confirmed"),
  ]);
  const failed = results.find((r) => r.error);
  if (failed) throw new Error("Could not load your leads", { cause: failed.error });
  const [total, contacted, interested, won, toContact] = results.map((r) => r.count ?? 0);
  return { total, contacted, interested, won, toContact };
}

/** The newest leads sent. */
export async function listRecentLeads(limit = 7) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("my_leads")
    .select(
      "id, delivered_at, incorrect, business_name, business_type, project_type, city, issue_date, status, dispute_outcome",
    )
    .order("delivered_at", { ascending: false })
    .order("issue_date", { ascending: false })
    .order("id")
    .limit(limit);
  if (error) throw new Error("Could not load your leads", { cause: error });
  return data;
}
