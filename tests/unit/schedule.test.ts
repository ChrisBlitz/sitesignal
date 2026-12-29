import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderReportEmail, reportLink } from "@/lib/reports/email";
import { nextRunAt, RUN_HOURS_UTC } from "@/lib/reports/schedule";

describe("the schedule", () => {
  it("is the one the host runs", () => {
    const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      crons: { path: string; schedule: string }[];
    };
    expect(crons).toEqual(
      RUN_HOURS_UTC.map((hour) => ({ path: "/api/cron/reports", schedule: `0 ${hour} * * *` })),
    );
  });

  it("names the next run, rolling over to the next day and month", () => {
    const next = (at: string) => nextRunAt(new Date(at)).toISOString();
    expect(next("2026-03-01T00:00:00Z")).toBe("2026-03-01T13:00:00.000Z");
    expect(next("2026-03-01T13:00:00Z")).toBe("2026-03-01T21:00:00.000Z");
    expect(next("2026-03-31T22:00:00Z")).toBe("2026-04-01T13:00:00.000Z");
  });
});

describe("the link in a report email", () => {
  it("points at the signed-in report, and is left out without an address", () => {
    expect(reportLink("https://app.example/", "abc")).toBe("https://app.example/reports/abc");
    expect(reportLink(undefined, "abc")).toBeNull();
    const without = renderReportEmail({ recipientName: "", intro: null, leads: [] });
    expect(without.html).not.toContain("/reports/");
    const link = "https://app.example/reports/abc";
    const with_ = renderReportEmail({ recipientName: "", intro: null, leads: [], link });
    expect(with_.html).toContain(`href="${link}"`);
    expect(with_.text).toContain(link);
  });
});
