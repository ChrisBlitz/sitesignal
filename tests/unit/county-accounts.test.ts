import { describe, expect, it } from "vitest";
import { accountListings, accountsFromLines, asOfDay, servedByName } from "@/lib/enrichment/county-accounts";
import { gradePermit, type ResearchPermit, type Listing } from "@/lib/enrichment/grade";

// Made-up businesses, laid out as the county's pages read.
const page = [
  "LOUDOUN COUNTY NEW BUSINESS ACCOUNTS",
  "BUSINESS NAME", "TRADE NAME", "ADDRESS", "CITY", "ST", "ZIP",
  "LANTERN TEST HOLDINGS LLC", "LANTERN DENTAL", "1 SAMPLE PLZ STE 10", "ASHBURN", "VA", "20147",
  "FERN TEST LAW PLLC", "1 SAMPLE PLZ STE 20", "ASHBURN", "VA", "20147-1234",
  " ", "ELSEWHERE TEST INC", "9 FAR RD", "RALEIGH", "NC", "27601",
  "Prepared by the Commissioner of the Revenue", "Oct 02, 2026",
];

describe("reading the county's business list", () => {
  it("reads one or two names, then the address, and keeps Virginia only", () => {
    expect(accountsFromLines(page)).toEqual([
      { legalName: "LANTERN TEST HOLDINGS LLC", tradeName: "LANTERN DENTAL", address: "1 SAMPLE PLZ STE 10", city: "ASHBURN", zip: "20147" },
      { legalName: "FERN TEST LAW PLLC", tradeName: "", address: "1 SAMPLE PLZ STE 20", city: "ASHBURN", zip: "20147" },
    ]);
  });

  it("reads nothing from a page without the column headings", () => {
    expect(accountsFromLines(["something", "else", "20147"])).toEqual([]);
  });

  it("finds the day the list runs to", () => {
    expect(asOfDay("As of October 02, 2026")).toBe("2026-10-02");
    expect(asOfDay("FROM Jul 01, 2026 TO Sep 30, 2026")).toBe("2026-09-30");
    expect(asOfDay("no date")).toBeNull();
  });

  it.each([
    ["Lantern Dental PLLC", "medical"],
    ["Fern Law Firm", "office"],
    ["Lantern Med Spa and Therapy", "unknown"],
    ["Fern Holdings LLC", "not_served"],
    ["Lantern LLC", "unknown"],
  ])("types %s as %s", (name, served) => {
    expect(servedByName(name)).toBe(served);
  });

  it("lists an account under its trade name, and its legal name when that differs", () => {
    const accounts = accountsFromLines(page);
    const listings = accountListings(accounts, accounts.slice(1), { release: "2026-10-02", retrievedOn: "2026-10-05" });
    expect(listings.map((l) => [l.name, l.category, l.phone])).toEqual([
      ["FERN TEST LAW PLLC", "New business account", ""],
      ["LANTERN DENTAL", "", ""],
      ["LANTERN TEST HOLDINGS LLC", "", ""],
    ]);
    expect(listings[2].recordId).toBe(`${listings[1].recordId}-legal`);
  });
});

describe("grading with a county account", () => {
  const permit = { description: "Interior alteration", address: "1 Sample Plz Ste 10", city: "Ashburn", zip: "20147" } as ResearchPermit;
  const listing = (over: Partial<Listing>): Listing => ({
    provider: "overture", origin: "test", license: "test", recordId: over.name ?? "r", release: "2026-10-01",
    retrievedOn: "2026-10-01", name: "Lantern Dental", street: "1 Sample Plz Ste 10", city: "Ashburn", zip: "20147",
    category: "", served: "medical", phone: "", website: "", email: "", updatedOn: "2026-09-01", ...over,
  });
  const county = (name: string) => listing({ provider: "loudoun", origin: "loudoun_business_accounts", name });
  const today = "2026-10-05";

  it("settles several listings at a suite by who holds the account", () => {
    const rivals = [listing({ name: "Lantern Dental", phone: "7035550100" }), listing({ name: "Orchard Optical", phone: "7035550101" })];
    expect(gradePermit(permit, rivals, today).grade).toBe("C");
    const settled = gradePermit(permit, [...rivals, county("Lantern Dental")], today);
    expect(settled.grade).toBe("B");
    expect(settled.matches[0]).toMatchObject({ name: "Lantern Dental", countyAccount: true, newAccount: false });
  });

  it("keeps a directory's name, and gives the county no credit for a suite it does not state", () => {
    const directory = listing({ name: "Lantern Dental", phone: "7035550100" });
    const [both] = gradePermit(permit, [directory, county("LANTERN DENTAL")], today).matches;
    expect(both).toMatchObject({ name: "Lantern Dental", countyAccount: true });
    const noSuite = listing({ provider: "loudoun", name: "LANTERN DENTAL", street: "1 Sample Plz" });
    expect(gradePermit(permit, [directory, noSuite], today).matches[0].countyAccount).toBe(false);
  });

  it("does not choose between two accounts at a suite", () => {
    expect(gradePermit(permit, [county("Lantern Dental"), county("Orchard Optical")], today).grade).toBe("C");
  });
});
