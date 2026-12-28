import { describe, expect, it } from "vitest";
import { canDispute } from "@/lib/billing/disputes";
import { evaluateGuarantee, type Delivery } from "@/lib/billing/guarantee";
import { billingPeriod } from "@/lib/billing/periods";
import { isIntroductoryPeriod } from "@/lib/billing/plan";
import { subscriptionAccess, type SubscriptionState } from "@/lib/billing/subscription";

const ANCHOR = "2026-10-01";
const october = billingPeriod(ANCHOR, 0);
const november = billingPeriod(ANCHOR, 1);
const december = billingPeriod(ANCHOR, 2);
const later = new Date("2027-03-01T12:00:00Z");

let nextId = 0;
function leads(count: number, day: string, extra: Partial<Delivery> = {}): Delivery[] {
  return Array.from({ length: count }, () => ({
    leadId: `lead-${nextId++}`,
    deliveredAt: new Date(`${day}T16:00:00Z`),
    invalidated: false,
    dispute: "none" as const,
    ...extra,
  }));
}

const paid = (cents: number, introductory = false) => ({
  paid: true,
  amountChargedCents: cents,
  introductory,
});

function judge(
  period: typeof october,
  deliveries: Delivery[],
  overrides: Partial<Parameters<typeof evaluateGuarantee>[0]> = {},
) {
  return evaluateGuarantee({
    period,
    deliveries,
    payment: period.index === 0 ? paid(9_900, true) : paid(15_000),
    alreadyRefunded: false,
    now: later,
    ...overrides,
  });
}

describe("six-lead guarantee", () => {
  it("counts both reports together: 3 + 3 meets it", () => {
    const deliveries = [...leads(3, "2026-11-14"), ...leads(3, "2026-11-28")];
    expect(judge(november, deliveries)).toEqual({ kind: "met", delivered: 6 });
  });

  it("refunds the full $150 for five leads", () => {
    expect(judge(november, leads(5, "2026-11-14"))).toEqual({
      kind: "refund",
      delivered: 5,
      amountCents: 15_000,
    });
  });

  it("refunds $99 in the first month", () => {
    expect(judge(october, leads(5, "2026-10-14"))).toMatchObject({ amountCents: 9_900 });
  });

  it("judges each period alone: two short months give two full refunds", () => {
    const deliveries = [...leads(2, "2026-11-14"), ...leads(4, "2026-12-14")];
    expect(judge(november, deliveries)).toMatchObject({ delivered: 2, amountCents: 15_000 });
    expect(judge(december, deliveries)).toMatchObject({ delivered: 4, amountCents: 15_000 });
  });

  it("does not carry extra or missing leads between periods", () => {
    const deliveries = [...leads(10, "2026-11-14"), ...leads(5, "2026-12-14")];
    expect(judge(december, deliveries)).toMatchObject({ kind: "refund", delivered: 5 });
  });

  it("counts by delivery time, using New York boundaries", () => {
    const lastMoment = leads(1, "2026-11-01", { deliveredAt: new Date(november.startsAt.getTime() - 1) });
    const firstMoment = leads(1, "2026-11-01", { deliveredAt: november.startsAt });
    expect(judge(november, [...lastMoment, ...firstMoment]).delivered).toBe(1);
    const nextPeriod = leads(1, "2026-12-01", { deliveredAt: november.endsAt });
    expect(judge(november, nextPeriod).delivered).toBe(0);
    expect(judge(december, nextPeriod).delivered).toBe(1);
  });

  it("counts one lead once and skips invalid and confirmed-disputed leads", () => {
    const [one] = leads(1, "2026-11-14");
    const deliveries = [
      one,
      { ...one },
      ...leads(1, "2026-11-14", { invalidated: true }),
      ...leads(1, "2026-11-14", { dispute: "confirmed" }),
      ...leads(1, "2026-11-14", { dispute: "rejected" }),
    ];
    expect(judge(november, deliveries).delivered).toBe(2);
  });

  it("turns six into a refund when a dispute is confirmed", () => {
    const deliveries = [...leads(5, "2026-11-14"), ...leads(1, "2026-11-28", { dispute: "confirmed" })];
    expect(judge(november, deliveries)).toMatchObject({ kind: "refund", delivered: 5 });
  });

  it("refunds $150 in the first month of a resubscription", () => {
    expect(judge(october, leads(5, "2026-10-14"), { payment: paid(15_000) })).toMatchObject({
      amountCents: 15_000,
    });
  });

  it("gives the introductory price once per customer", () => {
    expect(isIntroductoryPeriod(0, false)).toBe(true);
    expect(isIntroductoryPeriod(1, false)).toBe(false);
    expect(isIntroductoryPeriod(0, true)).toBe(false);
  });

  it("changes met into a refund when a lead is later found incorrect", () => {
    const deliveries = leads(6, "2026-11-14");
    expect(judge(november, deliveries).kind).toBe("met");
    const corrected = [{ ...deliveries[0], invalidated: true }, ...deliveries.slice(1)];
    expect(judge(november, corrected)).toEqual({ kind: "refund", delivered: 5, amountCents: 15_000 });
  });

  it("refunds nothing twice", () => {
    expect(judge(november, leads(5, "2026-11-14"), { alreadyRefunded: true })).toMatchObject({
      kind: "already_refunded",
    });
  });

  it("never refunds an unpaid period, and applies to it once paid late", () => {
    const deliveries = leads(2, "2026-11-14");
    const unpaid = { paid: false, amountChargedCents: 0, introductory: false };
    expect(judge(november, deliveries, { payment: unpaid })).toEqual({ kind: "unpaid", delivered: 2 });
    expect(judge(november, deliveries)).toMatchObject({ kind: "refund", amountCents: 15_000 });
  });

  it("asks for a person instead of refunding part of a discounted charge", () => {
    expect(judge(november, leads(1, "2026-11-14"), { payment: paid(12_000) })).toEqual({
      kind: "needs_review",
      delivered: 1,
      amountCents: 15_000,
      chargedCents: 12_000,
    });
  });
});

describe("waiting before a final answer", () => {
  it("waits while the period is open", () => {
    const now = new Date("2026-11-20T12:00:00Z");
    expect(judge(november, leads(9, "2026-11-14"), { now })).toMatchObject({ reason: "period_open" });
  });

  it("waits for the last dispute window before calling a period met", () => {
    const deliveries = leads(6, "2026-11-28");
    const at = (now: string) => judge(november, deliveries, { now: new Date(now) });
    expect(at("2026-12-12T20:00:00Z")).toMatchObject({ reason: "dispute_window" });
    expect(at("2026-12-13T12:00:00Z")).toEqual({ kind: "met", delivered: 6 });
  });

  it("waits for a pending dispute that could take a met period below six", () => {
    const deliveries = [...leads(5, "2026-11-14"), ...leads(1, "2026-11-14", { dispute: "pending" })];
    expect(judge(november, deliveries)).toMatchObject({ reason: "dispute_review" });
  });

  it("decides a short period as soon as it ends, windows and disputes or not", () => {
    const deliveries = [...leads(4, "2026-11-28"), ...leads(1, "2026-11-28", { dispute: "pending" })];
    expect(judge(november, deliveries, { now: november.endsAt })).toEqual({
      kind: "refund",
      delivered: 5,
      amountCents: 15_000,
    });
    const before = new Date(november.endsAt.getTime() - 1);
    expect(judge(november, deliveries, { now: before })).toMatchObject({ reason: "period_open" });
  });

  it("is not held up by a dispute on a lead already found incorrect", () => {
    const deliveries = [
      ...leads(6, "2026-11-14"),
      ...leads(1, "2026-11-14", { invalidated: true, dispute: "pending" }),
    ];
    expect(judge(november, deliveries)).toEqual({ kind: "met", delivered: 6 });
  });
});

describe("dispute window", () => {
  const delivered = new Date("2026-11-14T16:00:00Z");

  it("is open through the end of day 14 and closed on day 15", () => {
    expect(canDispute(delivered, new Date("2026-11-29T04:59:00Z"))).toBe(true);
    expect(canDispute(delivered, new Date("2026-11-29T05:00:00Z"))).toBe(false);
  });

  it("is not open before delivery", () => {
    expect(canDispute(delivered, new Date("2026-11-14T15:00:00Z"))).toBe(false);
  });
});

describe("subscription access", () => {
  const base: SubscriptionState = { status: "active", paidThrough: november.endsAt, pastDueSince: null };

  it("keeps a cancelled subscription until the paid period ends", () => {
    const cancelled = { ...base, status: "canceled" as const };
    expect(subscriptionAccess(cancelled, new Date("2026-11-20T12:00:00Z"))).toBe("active");
    expect(subscriptionAccess(cancelled, november.endsAt)).toBe("none");
  });

  it("allows a seven-day grace period after a failed payment, then pauses", () => {
    const pastDue: SubscriptionState = {
      ...base,
      status: "past_due",
      pastDueSince: new Date("2026-11-01T12:00:00Z"),
    };
    expect(subscriptionAccess(pastDue, new Date("2026-11-08T23:00:00Z"))).toBe("grace");
    expect(subscriptionAccess(pastDue, new Date("2026-11-09T12:00:00Z"))).toBe("paused");
  });

  it("gives nothing without a subscription", () => {
    expect(subscriptionAccess({ ...base, status: "none" }, later)).toBe("none");
  });
});
