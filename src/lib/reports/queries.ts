import { sentLeadSchema } from "@/lib/customer-leads/sent-lead";
import { isIneligibility, type Ineligibility } from "@/lib/matching/eligibility";
import { createClient } from "@/lib/supabase/server";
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
  company.anchor_date
    ? dueReport(
        {
          anchorDate: company.anchor_date,
          reportsSent: company.reports_sent,
          deliveredLeads: company.delivered_leads,
        },
        now,
      )
    : null;

/** Companies receiving service that are due a report this period, soonest first. */
export async function listDueReports(now = new Date()) {
  const rows = (await companies()).flatMap((company) => {
    const due = receiving(company) ? dueFor(company, now) : null;
    return due ? [{ ...company, due }] : [];
  });
  return rows.sort((a, b) => a.due.due.localeCompare(b.due.due) || a.name.localeCompare(b.name));
}

/** One company's next report, or null when there is no such company. */
export async function getReport(companyId: string, now = new Date()) {
  const supabase = await createClient();
  const [[company], items, draft] = await Promise.all([
    companies(companyId),
    supabase.rpc("report_items", { p_company_id: companyId }),
    supabase.from("reports").select("intro, version").eq("company_id", companyId).maybeSingle(),
  ]);
  if (items.error || draft.error) {
    throw new Error("Could not load the report", { cause: items.error ?? draft.error });
  }
  if (!company) return null;
  const leads = items.data.map((item) => ({
    assignmentId: item.assignment_id,
    leadId: item.lead_id,
    lead: sentLeadSchema.parse(item.lead),
    // A reason this screen doesn't know still holds the lead back.
    problem: (item.problem && isIneligibility(item.problem)
      ? item.problem
      : item.problem
        ? "lead_not_qualified"
        : null) as Ineligibility | null,
  }));
  return {
    company,
    due: dueFor(company, now),
    receiving: receiving(company),
    ready: leads.filter((item) => !item.problem),
    held: leads.filter((item) => item.problem),
    intro: draft.data?.intro ?? "",
    version: draft.data?.version ?? 0,
  };
}
