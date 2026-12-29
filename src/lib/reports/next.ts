import { billingPeriod, periodContaining, reportDueDays } from "@/lib/billing/periods";
import { dayOf, startOfDay, type Day } from "@/lib/dates";
import { dueReport } from "./due";

export interface ReportSchedule {
  anchorDate: Day;
  reportsSent: number;
  deliveredLeads: number;
  /** Set when the subscription is cancelled: nothing is sent from this instant. */
  endsAt: Date | null;
}

/**
 * When a customer should next expect a report: a day, "preparing" when that day
 * has passed without one, or null when the subscription ends first.
 */
export function nextReport(company: ReportSchedule, now: Date): Day | "preparing" | null {
  const current = dueReport(company, now);
  if (current?.overdue) return "preparing";
  let due = current?.due;
  if (!due) {
    // Before the first period, or with this period's reports all sent.
    const period = periodContaining(company.anchorDate, now);
    due = reportDueDays(billingPeriod(company.anchorDate, period ? period.index + 1 : 0))[0];
  }
  if (due < dayOf(now)) return "preparing";
  return company.endsAt && startOfDay(due) >= company.endsAt ? null : due;
}
