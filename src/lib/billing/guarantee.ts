import { dayOf } from "@/lib/dates";
import { lastDisputeDay } from "./disputes";
import type { BillingPeriod } from "./periods";
import { GUARANTEED_LEADS, planPriceCents } from "./plan";

/** One lead as delivered to one company. */
export interface Delivery {
  leadId: string;
  deliveredAt: Date;
  /** An admin found the lead materially wrong or unqualified. */
  invalidated: boolean;
  dispute: "none" | "pending" | "confirmed" | "rejected";
}

export interface PeriodPayment {
  paid: boolean;
  /** Sold at the once-per-customer introductory price. */
  introductory: boolean;
  amountChargedCents: number;
}

export type GuaranteeOutcome =
  | { kind: "waiting"; delivered: number; reason: "period_open" | "dispute_window" | "dispute_review" }
  | { kind: "met"; delivered: number }
  | { kind: "refund"; delivered: number; amountCents: number }
  | { kind: "unpaid"; delivered: number }
  /** Charged less than plan price, so a full card refund is impossible. Never refund part. */
  | { kind: "needs_review"; delivered: number; amountCents: number; chargedCents: number }
  | { kind: "already_refunded"; delivered: number };

const inPeriod = (delivery: Delivery, period: BillingPeriod) =>
  delivery.deliveredAt >= period.startsAt && delivery.deliveredAt < period.endsAt;

/** Leads that count in a period, across both reports. Each lead counts once. */
export function countDelivered(deliveries: Delivery[], period: BillingPeriod): number {
  const counted = deliveries.filter(
    (d) => inPeriod(d, period) && !d.invalidated && d.dispute !== "confirmed",
  );
  return new Set(counted.map((d) => d.leadId)).size;
}

/**
 * Judges one period from its own deliveries and payment. Earlier periods,
 * refunds and discounts are not inputs, so they cannot change the result.
 * Run it again when an admin later finds a lead incorrect: a period that had
 * met the guarantee can then come out as a refund.
 */
export function evaluateGuarantee({
  period,
  deliveries,
  payment,
  alreadyRefunded,
  now,
}: {
  period: BillingPeriod;
  deliveries: Delivery[];
  payment: PeriodPayment;
  alreadyRefunded: boolean;
  now: Date;
}): GuaranteeOutcome {
  const delivered = countDelivered(deliveries, period);
  if (alreadyRefunded) return { kind: "already_refunded", delivered };
  if (now < period.endsAt) return { kind: "waiting", delivered, reason: "period_open" };

  // Disputes and late findings can only lower the count, so a short period is
  // decided as soon as it ends. Only a met one has to wait for them.
  if (delivered >= GUARANTEED_LEADS) {
    const open = deliveries.filter((d) => inPeriod(d, period) && !d.invalidated);
    if (open.some((d) => d.dispute === "none" && dayOf(now) <= lastDisputeDay(d.deliveredAt))) {
      return { kind: "waiting", delivered, reason: "dispute_window" };
    }
    if (open.some((d) => d.dispute === "pending")) {
      return { kind: "waiting", delivered, reason: "dispute_review" };
    }
    return { kind: "met", delivered };
  }

  if (!payment.paid) return { kind: "unpaid", delivered };

  const amountCents = planPriceCents(payment.introductory);
  if (payment.amountChargedCents < amountCents) {
    return { kind: "needs_review", delivered, amountCents, chargedCents: payment.amountChargedCents };
  }
  return { kind: "refund", delivered, amountCents };
}
