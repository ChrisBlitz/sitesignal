import { addDays, dayOf } from "@/lib/dates";
import { DEFAULT_GRACE_DAYS } from "./plan";

export interface SubscriptionState {
  status: "none" | "active" | "past_due" | "canceled";
  /** The instant the paid-for period ends. */
  paidThrough: Date | null;
  /** When the unpaid charge first failed. */
  pastDueSince: Date | null;
}

export type Access = "active" | "grace" | "paused" | "none";

/**
 * Cancelling only stops renewal, so access lasts to the end of the paid period.
 * A failed payment keeps access for the grace period, then pauses it.
 */
export function subscriptionAccess(
  subscription: SubscriptionState,
  now: Date,
  graceDays: number = DEFAULT_GRACE_DAYS,
): Access {
  switch (subscription.status) {
    case "none":
      return "none";
    case "active":
      return "active";
    case "canceled":
      return subscription.paidThrough && now < subscription.paidThrough ? "active" : "none";
    case "past_due": {
      if (!subscription.pastDueSince) return "paused";
      const lastGraceDay = addDays(dayOf(subscription.pastDueSince), graceDays);
      return dayOf(now) <= lastGraceDay ? "grace" : "paused";
    }
  }
}

/** Whether reports and paid features continue. */
export const receivesService = (access: Access) => access === "active" || access === "grace";
