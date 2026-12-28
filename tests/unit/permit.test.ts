import { describe, expect, it } from "vitest";
import { addDays, dayOf, formatDay, isDay } from "@/lib/dates";
import { containsPattern, parsePermitFilters, permitSchema } from "@/lib/validation/permit";

const valid = {
  permitNumber: "SMP-2026-1219",
  issuingAuthorityId: "8f9a2c1e-8b4d-4c3a-9a57-1d2e3f4a5b6c",
  address: "1240 Copper Kettle Ct, Suite 200",
  city: "Sterling",
  countyId: "6f9a2c1e-8b4d-4c3a-9a57-1d2e3f4a5b6c",
  projectType: "tenant_improvement" as const,
  issueDate: "2026-01-24",
  applicant: "",
  description: "Interior build-out.",
  sourceUrl: "https://records.example.com/permits/1219",
};

const invalidFields = (change: Record<string, unknown>) =>
  permitSchema.safeParse({ ...valid, ...change }).error?.issues.map((issue) => issue.path[0]) ?? [];

describe("permit entry", () => {
  it("accepts a complete permit with no applicant", () => {
    expect(permitSchema.parse(valid)).toEqual(valid);
  });

  it("tidies spacing", () => {
    const parsed = permitSchema.parse({ ...valid, permitNumber: " SMP-1 ", city: "South   Riding" });
    expect(parsed).toMatchObject({ permitNumber: "SMP-1", city: "South Riding" });
  });

  it.each([
    "permitNumber",
    "issuingAuthorityId",
    "address",
    "city",
    "countyId",
    "projectType",
    "issueDate",
    "description",
    "sourceUrl",
  ])("requires %s", (field) => {
    expect(invalidFields({ [field]: "  " })).toContain(field);
  });

  it.each(["records.example.com", "javascript:alert(1)", "ftp://example.com/a", "https://nodot"])(
    "refuses the source link %s",
    (sourceUrl) => {
      expect(invalidFields({ sourceUrl })).toContain("sourceUrl");
    },
  );

  it("accepts today but not a future or impossible date", () => {
    const today = dayOf(new Date());
    expect(invalidFields({ issueDate: today })).toEqual([]);
    expect(invalidFields({ issueDate: addDays(today, 1) })).toContain("issueDate");
    expect(invalidFields({ issueDate: "2026-02-30" })).toContain("issueDate");
  });

  it("refuses dates before 2000, including a two-digit year typed as a year", () => {
    expect(invalidFields({ issueDate: "2000-01-01" })).toEqual([]);
    expect(invalidFields({ issueDate: "1999-12-31" })).toContain("issueDate");
    for (const issueDate of ["0026-01-24", "0099-12-31", "0000-01-01"]) {
      expect(isDay(issueDate)).toBe(false);
      expect(invalidFields({ issueDate })).toContain("issueDate");
    }
  });

  it("formats a date without shifting it by time zone", () => {
    expect(formatDay("2026-12-01")).toBe("Dec 1, 2026");
  });
});

describe("permit filters", () => {
  it("reads valid filters", () => {
    expect(
      parsePermitFilters({ q: " kettle ", county: valid.countyId, status: "new", page: "3" }),
    ).toEqual({ q: "kettle", county: valid.countyId, status: "new", page: 3 });
  });

  it("ignores anything invalid", () => {
    expect(
      parsePermitFilters({ q: ["a", "b"], county: "1 or 1=1", status: "toString", page: "-2" }),
    ).toEqual({ q: "", county: "", status: "", page: 1 });
  });

  it("treats wildcard characters as ordinary text", () => {
    expect(containsPattern("50%_A\\*")).toBe("%50\\%\\_a\\\\_%");
  });
});
