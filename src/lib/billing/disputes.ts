import { addDays, dayOf, type Day } from "@/lib/dates";
import { DISPUTE_WINDOW_DAYS } from "./plan";

/** The last day a customer may dispute a lead. Delivery day is day 0. */
export function lastDisputeDay(deliveredAt: Date): Day {
  return addDays(dayOf(deliveredAt), DISPUTE_WINDOW_DAYS);
}

export function canDispute(deliveredAt: Date, now: Date): boolean {
  return now >= deliveredAt && dayOf(now) <= lastDisputeDay(deliveredAt);
}
