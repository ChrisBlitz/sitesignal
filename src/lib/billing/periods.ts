import { addDays, addMonths, dayOf, daysBetween, startOfDay, type Day } from "@/lib/dates";

/**
 * One monthly billing period, counted from the subscription anniversary.
 * It runs from the start of `startsOn` up to, not including, the start of
 * `nextStartsOn`.
 */
export interface BillingPeriod {
  index: number;
  startsOn: Day;
  lastDay: Day;
  nextStartsOn: Day;
  startsAt: Date;
  endsAt: Date;
}

/**
 * Always counted from the original anchor, so a subscription started on the
 * 31st returns to the 31st after a shorter month.
 */
export function billingPeriod(anchor: Day, index: number): BillingPeriod {
  if (!Number.isInteger(index) || index < 0) throw new RangeError(`Invalid period: ${index}`);
  const startsOn = addMonths(anchor, index);
  const nextStartsOn = addMonths(anchor, index + 1);
  return {
    index,
    startsOn,
    lastDay: addDays(nextStartsOn, -1),
    nextStartsOn,
    startsAt: startOfDay(startsOn),
    endsAt: startOfDay(nextStartsOn),
  };
}

export function periodContaining(anchor: Day, instant: Date): BillingPeriod | null {
  const day = dayOf(instant);
  if (day < anchor) return null;
  // Months are at most 31 days, so this never overshoots.
  let index = Math.floor(daysBetween(anchor, day) / 31);
  while (addMonths(anchor, index + 1) <= day) index += 1;
  return billingPeriod(anchor, index);
}

/** The days of a billed period that its report dates come from. */
export type ReportPeriod = Pick<BillingPeriod, "startsOn" | "lastDay" | "nextStartsOn">;

/**
 * The two report due dates: day 14, and two days before the period ends, where
 * the first day of the period is day 1. Both always fall inside the period.
 */
export function reportDueDays(period: ReportPeriod): [Day, Day] {
  return [addDays(period.startsOn, 13), addDays(period.nextStartsOn, -3)];
}
