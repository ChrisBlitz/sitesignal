import { describe, expect, it } from "vitest";
import { compareAddresses, parseAddress, suiteInText } from "@/lib/enrichment/address";
import { servedByNppes, servedByOverture, servedOf } from "@/lib/enrichment/category";
import { gradePermit, matchListings, type Listing, type ResearchPermit } from "@/lib/enrichment/grade";
import { distinctive, namedInText } from "@/lib/enrichment/names";
import { nearPermits, proposalFor, researchPermit } from "@/lib/enrichment/pipeline";
import { toCsv, viewOf, type Finding } from "@/lib/enrichment/report";
import { nppesListings, overtureListing } from "@/lib/enrichment/sources";

// Every business, address and number here is made up.
const TODAY = "2026-03-01";
const at = (line: string, zip = "20147") => parseAddress(line, "Ashburn", zip)!;

const permit = (over: Partial<ResearchPermit> = {}): ResearchPermit => ({
  address: "100 Example Dr Unit: 200",
  city: "Ashburn",
  zip: "20147",
  applicant: "",
  description: "Tenant fit-up.",
  ...over,
});
const listing = (name: string, over: Partial<Listing> = {}): Listing => ({
  provider: "overture",
  origin: "meta",
  license: "CDLA-Permissive-2.0",
  recordId: name,
  release: "2026-02-18.0",
  retrievedOn: "2026-02-20",
  name,
  street: "100 Example Drive Suite 200",
  city: "Ashburn",
  zip: "20147",
  category: "health_care/outpatient_care_facility/dental_clinic",
  served: "medical",
  phone: "703-555-0100",
  website: "",
  email: "",
  updatedOn: "2026-01-01",
  ...over,
});
const grade = (p: ResearchPermit, ...listings: Listing[]) => gradePermit(p, listings, TODAY);

describe("addresses", () => {
  it("matches the same suite however the unit and street type are written", () => {
    expect(compareAddresses(at("100 EXAMPLE DR Unit: 200"), at("100 Example Drive, Ste 200"))).toBe("suite");
    expect(compareAddresses(at("100 Example Dr #200"), at("100 Example Dr Suite 0200"))).toBe("suite");
  });

  it("keeps a different suite apart, and compares none when one side states none", () => {
    expect(compareAddresses(at("100 Example Dr Suite 200"), at("100 Example Dr Suite 210"))).toBe("other_suite");
    expect(compareAddresses(at("100 Example Dr Suite 200"), at("100 Example Dr"))).toBe("building");
  });

  it.each([
    ["another house number", "102 Example Dr"],
    ["another street type", "100 Example Ct"],
    ["another street", "100 Sample Dr"],
  ])("does not match %s", (_, other) => {
    expect(compareAddresses(at("100 Example Dr"), at(other))).toBeNull();
  });

  it("keeps directions and ZIP codes apart, and falls back to the city", () => {
    expect(compareAddresses(at("5 Sample St NW"), at("5 Sample St NE"))).toBeNull();
    expect(compareAddresses(at("5 Sample St", "20147"), at("5 Sample St", "20148"))).toBeNull();
    expect(compareAddresses(at("5 Sample St", ""), at("5 Sample St"))).toBe("building");
    expect(compareAddresses(at("5 Sample St", ""), parseAddress("5 Sample St", "Leesburg")!)).toBeNull();
  });

  it("refuses text without a house number and reads one suite from a description", () => {
    expect(parseAddress("Example Plaza", "Ashburn")).toBeNull();
    expect(suiteInText("Fit-up of Suite 123 for a clinic in suite 123.")).toBe("123");
    expect(suiteInText("Combine suite 100 and suite 110.")).toBe("");
  });
});

describe("names and types", () => {
  it("needs the whole name, or every distinctive word of at least two", () => {
    expect(namedInText("Quibble Dental", "New office for Quibble Dental, LLC")).toBe(true);
    expect(namedInText("Harbor Finch Pediatrics Center", "Finch and Harbor fit-up, pediatrics")).toBe(true);
    expect(namedInText("Quibble Dental", "A dental office")).toBe(false);
    expect(namedInText("Ashburn Medical Center", "A medical center in Ashburn")).toBe(false);
    expect(distinctive("Ashburn Dental Group LLC")).toEqual([]);
  });

  it("maps categories to the served types", () => {
    expect(servedByOverture("health_care/outpatient_care_facility/dental_clinic")).toBe("medical");
    expect(servedByOverture("services_and_business/legal_service")).toBe("office");
    expect(servedByOverture("food_and_drink/restaurant")).toBe("not_served");
    expect(servedByOverture("health_care/hospital")).toBe("not_served");
    expect(servedByOverture("")).toBe("unknown");
    expect(servedByNppes("1223G0001X")).toBe("medical");
    expect(servedByNppes("251E00000X")).toBe("not_served");
    expect(servedOf(["unknown", "office"])).toBe("office");
  });
});

describe("grades", () => {
  const named = permit({ description: "Fit-up for Quibble Dental." });

  it("A: the permit names it and it is listed at the same suite", () => {
    expect(grade(named, listing("Quibble Dental"))).toMatchObject({ grade: "A", served: "medical", businessName: "Quibble Dental" });
  });

  it("B: one business at the suite that the permit does not name", () => {
    const result = grade(permit(), listing("Quibble Dental"));
    expect(result.grade).toBe("B");
    expect(result.reasons[0]).toContain("previous tenant");
  });

  it("B: named, but the listing gives no suite", () => {
    expect(grade(named, listing("Quibble Dental", { street: "100 Example Dr" })).grade).toBe("B");
  });

  it.each([
    ["several businesses share the suite", permit(), [listing("Quibble Dental"), listing("Marlow Legal", { phone: "703-555-0111" })]],
    ["it is listed at a different suite", named, [listing("Quibble Dental", { street: "100 Example Dr Suite 310" })]],
    ["sources give different phones", named, [listing("Quibble Dental"), listing("Quibble Dental", { recordId: "2", origin: "nppes", provider: "nppes", phone: "703-555-0199" })]],
    ["the permit names another business", permit({ description: "New space for Marlow Legal Partners LLC." }), [listing("Quibble Dental")]],
    ["it names one with a lower-case ending", permit({ description: "Office for Marlow Care Services llc ." }), [listing("Quibble Dental")]],
    ["the applicant trades under another name", permit({ applicant: "Marlow Aero LLC dba Sparrow" }), [listing("Quibble Dental")]],
  ])("C: %s", (_, p, listings) => {
    expect(grade(p, ...listings).grade).toBe("C");
  });

  it("D: nothing at the address, or only unnamed neighbours", () => {
    expect(grade(permit()).grade).toBe("D");
    expect(grade(permit(), listing("Quibble Dental", { street: "100 Example Dr Suite 900" })).grade).toBe("D");
    expect(grade(permit({ address: "100 Example Dr" }), listing("Quibble Dental")).grade).toBe("D");
    expect(grade(permit({ address: "Example Plaza" }), listing("Quibble Dental")).grade).toBe("D");
  });

  it("never offers a public body as a prospect", () => {
    const [match] = matchListings(permit(), [listing("Loudoun County Parks", { served: "office" })], TODAY);
    expect(match.served).toBe("not_served");
  });

  it("flags a listing not updated for a year", () => {
    const [match] = matchListings(permit(), [listing("Quibble Dental", { updatedOn: "2024-12-01" })], TODAY);
    expect(match.stale).toBe(true);
  });
});

describe("deduplication", () => {
  const merged = (...listings: Listing[]) => matchListings(permit(), listings, TODAY).length;

  it("joins the same name, or a shared phone with a shared distinctive word", () => {
    expect(merged(listing("Quibble Dental"), listing("Quibble Dental LLC", { recordId: "2" }))).toBe(1);
    expect(merged(listing("Quibble Dental"), listing("Quibble Family Dentistry", { recordId: "2" }))).toBe(1);
  });

  it("never joins on a similar name alone, on a phone alone, or across suites", () => {
    expect(merged(listing("Quibble Dental"), listing("Quibble Orthodontics", { recordId: "2", phone: "703-555-0111" }))).toBe(2);
    expect(merged(listing("Quibble Dental"), listing("Marlow Legal", { recordId: "2" }))).toBe(2);
    expect(
      merged(listing("Quibble Dental"), listing("Quibble Dental", { recordId: "2", street: "100 Example Dr Suite 900" })),
    ).toBe(2);
  });
});

describe("proposals", () => {
  const forResearch = (over: Partial<ResearchPermit> = {}) => ({ id: "p", excluded: false, confirmed: false, ...permit(over) });

  it("proposes a corroborated business with its sources, and no contact in the permanent evidence", () => {
    const found = researchPermit(forResearch({ description: "For Quibble Dental." }), [listing("Quibble Dental", { email: "a@quibble.example" })], TODAY);
    expect(found.proposal?.evidence).toHaveLength(1);
    expect(JSON.stringify(found.proposal)).not.toMatch(/555-0100|a@quibble/);
  });

  it("proposes nothing that is not served, conflicting or unknown", () => {
    const result = grade(permit(), listing("Quibble Grill", { served: "not_served" }));
    expect(proposalFor(result, permit())).toBeNull();
    expect(researchPermit(forResearch(), [], TODAY).proposal).toBeUndefined();
  });

  it("gives the same fingerprint for the same facts from a newer release", () => {
    const run = (release: string) => researchPermit(forResearch(), [listing("Quibble Dental", { release })], TODAY).inputHash;
    expect(run("2026-02-18.0")).toBe(run("2026-03-18.0"));
  });
});

describe("source records", () => {
  const read = { release: "r1", retrievedOn: "2026-02-20" };

  it("reads an Overture place and skips a closed or unusable one", () => {
    const line = {
        id: "o1",
        names: { primary: "Quibble Dental" },
        addresses: [{ freeform: "100 Example Dr Ste 200", locality: "Ashburn", postcode: "20147-1000", region: "VA" }],
        phones: ["+17035550100"],
        websites: ["javascript:alert(1)"],
        emails: null,
        taxonomy: { hierarchy: ["health_care", "outpatient_care_facility", "dental_clinic"] },
        sources: [{ property: "", dataset: "meta", license: "CDLA-Permissive-2.0", update_time: "2026-02-07T00:00:00Z" }],
    };
    expect(overtureListing(line, read)).toMatchObject({ phone: "703-555-0100", website: "", zip: "20147", updatedOn: "2026-02-07", served: "medical" });
    expect(overtureListing({ ...line, operating_status: "permanently_closed" }, read)).toBeNull();
    expect(overtureListing({ nonsense: true }, read)).toBeNull();
  });

  it("reads an organisation's practice location and nothing about a person", () => {
    const item = {
      number: 1234567890,
      basic: { organization_name: "QUIBBLE DENTAL", status: "A", last_updated: "2025-05-05", authorized_official_first_name: "PAT" },
      addresses: [
        { address_purpose: "MAILING", address_1: "1 Home St", state: "VA" },
        { address_purpose: "LOCATION", address_1: "100 EXAMPLE DR", address_2: "STE 200", city: "ASHBURN", state: "VA", postal_code: "201471234", telephone_number: "703-555-0100" },
      ],
      taxonomies: [{ code: "1223G0001X", desc: "Dentist", primary: true }],
    };
    const listings = nppesListings(item, read);
    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({ recordId: "1234567890", zip: "20147", served: "medical" });
    expect(JSON.stringify(listings)).not.toMatch(/PAT|Home St/);
  });

  it("keeps only listings in a permit's building", () => {
    const kept = nearPermits([listing("Quibble Dental"), listing("Marlow Legal", { street: "9 Elsewhere Rd" })], [permit()]);
    expect(kept.map((l) => l.name)).toEqual(["Quibble Dental"]);
  });
});

describe("report", () => {
  it("sorts findings into what an admin does next", () => {
    const view = (grade: Finding["grade"], served: Finding["served"]) => viewOf({ grade, served, confirmed: false });
    expect([view("A", "medical"), view("B", "office"), view("B", "unknown"), view("C", "office"), view("A", "not_served"), view("D", "unknown"), view(null, "unknown")]).toEqual(
      ["ready", "check", "conflicts", "conflicts", "not_served", "unknown", "failed"],
    );
  });

  it("never lets a listed name run as a spreadsheet formula", () => {
    const found = {
      permitNumber: "B-1", address: "1 A St", city: "Ashburn", view: "ready", grade: "A", served: "office",
      businessName: '=HYPERLINK("x")', reasons: [], failure: "", matches: [], checkedAt: "2026-02-20T00:00:00Z",
    } as unknown as Finding;
    expect(toCsv([found])).toContain('"\'=HYPERLINK(""x"")"');
  });
});
