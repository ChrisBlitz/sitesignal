import { describe, expect, it } from "vitest";
import { billingPeriod, periodContaining, reportDueDays } from "@/lib/billing/periods";
import { addDays, dayOf, daysBetween, startOfDay } from "@/lib/dates";

describe("New York days", () => {
  it("starts a day at New York midnight in winter and summer", () => {
    expect(startOfDay("2027-01-15").toISOString()).toBe("2027-01-15T05:00:00.000Z");
    expect(startOfDay("2027-07-15").toISOString()).toBe("2027-07-15T04:00:00.000Z");
  });

  it("handles the days the clocks change", () => {
    // Spring forward (23 hours) and fall back (25 hours).
    const hours = (day: string) =>
      (startOfDay(addDays(day, 1)).getTime() - startOfDay(day).getTime()) / 3_600_000;
    expect(hours("2027-03-14")).toBe(23);
    expect(hours("2026-11-01")).toBe(25);
  });

  it("puts a late-evening UTC time on the New York date", () => {
    expect(dayOf(new Date("2027-01-01T04:59:59Z"))).toBe("2026-12-31");
    expect(dayOf(new Date("2027-01-01T05:00:00Z"))).toBe("2027-01-01");
  });
});

describe("anniversary periods", () => {
  it("runs from one anniversary to the day before the next", () => {
    expect(billingPeriod("2026-10-12", 0)).toMatchObject({
      startsOn: "2026-10-12",
      lastDay: "2026-11-11",
      nextStartsOn: "2026-11-12",
    });
  });

  it("returns to the 31st after a short month", () => {
    const starts = [0, 1, 2, 3, 4].map((i) => billingPeriod("2026-12-31", i).startsOn);
    expect(starts).toEqual(["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  it("uses 29 February in a leap year", () => {
    expect(billingPeriod("2028-01-31", 1).startsOn).toBe("2028-02-29");
  });

  it.each(["2026-10-01", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2027-01-30"])(
    "covers every instant from %s with no gap or overlap, and keeps reports inside",
    (anchor) => {
      for (let index = 0; index < 30; index++) {
        const period = billingPeriod(anchor, index);
        expect(billingPeriod(anchor, index + 1).startsAt).toEqual(period.endsAt);

        const length = daysBetween(period.startsOn, period.nextStartsOn);
        expect(length).toBeGreaterThanOrEqual(28);
        expect(length).toBeLessThanOrEqual(31);

        const [first, second] = reportDueDays(period);
        expect(daysBetween(period.startsOn, first)).toBe(13);
        expect(daysBetween(period.startsOn, second)).toBe(length - 3);
        expect(second > first && second < period.lastDay).toBe(true);

        expect(periodContaining(anchor, period.startsAt)?.index).toBe(index);
        expect(periodContaining(anchor, new Date(period.endsAt.getTime() - 1))?.index).toBe(index);
      }
    },
  );

  it("has no period before the subscription starts", () => {
    expect(periodContaining("2026-10-12", new Date("2026-10-11T12:00:00Z"))).toBeNull();
  });
});
