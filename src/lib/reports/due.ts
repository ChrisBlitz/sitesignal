import { periodContaining, reportDueDays, type BillingPeriod } from "@/lib/billing/periods";
import { GUARANTEED_LEADS, REPORTS_PER_PERIOD } from "@/lib/billing/plan";
import { dayOf, type Day } from "@/lib/dates";

export interface DueReport {
  number: 1 | 2 | "top-up";
  due: Day;
  overdue: boolean;
  period: BillingPeriod;
}

/**
 * The next report a company is due in its current period, or null when its
 * period hasn't started or nothing more is due. The top-up exists only while
 * the company is short of six after both reports, and is due by the last day.
 */
export function dueReport(
  company: { anchorDate: Day; reportsSent: number; deliveredLeads: number },
  now: Date,
): DueReport | null {
  const period = periodContaining(company.anchorDate, now);
  if (!period) return null;
  const { reportsSent, deliveredLeads } = company;
  let number: DueReport["number"];
  let due: Day;
  if (reportsSent < REPORTS_PER_PERIOD) {
    number = reportsSent === 0 ? 1 : 2;
    due = reportDueDays(period)[reportsSent];
  } else if (reportsSent === REPORTS_PER_PERIOD && deliveredLeads < GUARANTEED_LEADS) {
    number = "top-up";
    due = period.lastDay;
  } else {
    return null;
  }
  return { number, due, overdue: dayOf(now) > due, period };
}

export const reportName = (number: DueReport["number"]) =>
  number === "top-up" ? "Top-up report" : `Report ${number}`;
