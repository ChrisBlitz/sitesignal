import { describe, expect, it } from "vitest";
import {
  blockReasonSchema,
  companySettingsSchema,
  isWebLink,
  normalizeWebsite,
  type CompanySettings,
} from "../../src/lib/validation/company";

const county = "0b8a3b6e-3c4f-4a7e-9a55-7e0f2f4a1c11";
const valid: CompanySettings = {
  name: "Potomac Ridge Cleaning",
  website: "",
  phone: "",
  employeeRange: "",
  counties: [county],
  waitlist: [],
  specialties: ["office"],
};
const problems = (over: Partial<Record<keyof CompanySettings, unknown>>) =>
  companySettingsSchema.safeParse({ ...valid, ...over }).error?.issues.map((i) => i.path[0]) ?? [];

describe("company settings", () => {
  it("needs only a name, a county or waitlist, and a specialty", () => {
    expect(problems({})).toEqual([]);
    expect(problems({ counties: [], waitlist: [county] })).toEqual([]);
  });

  it("reports every missing thing at once", () => {
    expect(problems({ name: " ", counties: [], specialties: [] }).toSorted()).toEqual([
      "counties",
      "name",
      "specialties",
    ]);
  });

  it.each(["name", "website", "phone"] as const)("refuses invisible text as the %s", (field) => {
    expect(problems({ [field]: "\u200b\u2060" })).toContain(field);
  });

  it.each(["703-555-0100", "(703) 555-0100", "+1 703 555 0100 x4", ""])("accepts phone %j", (phone) => {
    expect(problems({ phone })).toEqual([]);
  });

  it.each(["555-0100", "call us", "703-555-0100 <b>"])("refuses phone %j", (phone) => {
    expect(problems({ phone })).toEqual(["phone"]);
  });

  it("stores a website with its scheme", () => {
    expect(companySettingsSchema.parse({ ...valid, website: " Example.com " }).website).toBe(
      "https://Example.com",
    );
    expect(normalizeWebsite("http://example.com/about")).toBe("http://example.com/about");
    expect(normalizeWebsite("")).toBe("");
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,hi",
    "ftp://example.com",
    "//example.com",
    "not a website",
    "localhost",
    "https://user:secret@example.com",
  ])("refuses website %j", (website) => {
    expect(problems({ website })).toEqual(["website"]);
  });

  it("links only http and https, whatever was stored", () => {
    expect(isWebLink("https://example.com")).toBe(true);
    for (const value of ["javascript:alert(1)", " https://x.com", "example.com", "https://"]) {
      expect(isWebLink(value), value).toBe(false);
    }
  });
});

describe("a block reason", () => {
  it("must be visible and short enough", () => {
    expect(blockReasonSchema.safeParse({ reason: "Chargeback" }).success).toBe(true);
    for (const reason of ["", "  ", "\u200b", "x".repeat(501)]) {
      expect(blockReasonSchema.safeParse({ reason }).success).toBe(false);
    }
  });
});
