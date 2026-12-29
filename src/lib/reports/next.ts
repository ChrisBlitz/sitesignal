import { type ReportPeriod } from "@/lib/billing/periods";
import { addDays, dayOf, startOfDay, type Day } from "@/lib/dates";
import { dueReport } from "./due";

export interface ReportSchedule {
  /** The billed period that holds now. */
  period: ReportPeriod;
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
  // With this period's reports all sent, day 14 of the next one.
  const due = current?.due ?? addDays(company.period.nextStartsOn, 13);
  if (due < dayOf(now)) return "preparing";
  return company.endsAt && startOfDay(due) >= company.endsAt ? null : due;
}
