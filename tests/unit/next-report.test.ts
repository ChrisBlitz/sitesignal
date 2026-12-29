import { describe, expect, it } from "vitest";
import { nextReport } from "@/lib/reports/next";

const on = (day: string) => new Date(`${day}T17:00:00Z`);
const company = { anchorDate: "2026-12-01", reportsSent: 0, deliveredLeads: 0, endsAt: null };

describe("when the next report is due", () => {
  it("gives the next due day in this period", () => {
    expect(nextReport(company, on("2026-12-05"))).toBe("2026-12-14");
    expect(nextReport({ ...company, reportsSent: 1 }, on("2026-12-20"))).toBe("2026-12-29");
  });

  it("says it is being prepared once the day has passed", () => {
    expect(nextReport(company, on("2026-12-20"))).toBe("preparing");
  });

  it("looks to the next period once this one is complete", () => {
    const done = { ...company, reportsSent: 2, deliveredLeads: 8 };
    expect(nextReport(done, on("2026-12-30"))).toBe("2027-01-14");
  });

  it("starts with the first period when it hasn't begun", () => {
    expect(nextReport(company, on("2026-11-20"))).toBe("2026-12-14");
  });

  it("expects nothing after a cancelled subscription ends", () => {
    const ending = { ...company, reportsSent: 2, deliveredLeads: 8 };
    const endsAt = new Date("2027-01-01T05:00:00Z");
    expect(nextReport({ ...ending, endsAt }, on("2026-12-30"))).toBeNull();
    expect(nextReport({ ...company, endsAt }, on("2026-12-05"))).toBe("2026-12-14");
  });
});
