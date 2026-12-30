import { describe, expect, it } from "vitest";
import { gradePermit, type Listing } from "@/lib/enrichment/grade";
import { nppesListings, overtureListing } from "@/lib/enrichment/sources";
import { statesAddress } from "@/lib/enrichment/website";
import { classifyPermit } from "@/lib/permits/classify";
import { evaluate, type EvaluateInput } from "@/lib/pipeline/evaluate";
import { assessOccupancy } from "@/lib/research/occupancy";

// Every name and address here is invented.
const read = { release: "2026-12-01", retrievedOn: "2026-12-30" };
const TODAY = "2026-12-30";
const permit = { address: "44 Sample Plz Unit: 200", city: "Ashburn", zip: "20147", applicant: "", description: "New tenant layout" };
const listing = (over: Partial<Listing> = {}): Listing => ({
  provider: "overture", origin: "one", license: "x", recordId: "1", release: read.release, retrievedOn: TODAY,
  name: "Invented Clinic", street: "44 Sample Plz Ste 200", city: "Ashburn", zip: "20147", category: "",
  served: "medical", phone: "703-555-0100", website: "", email: "", updatedOn: "2026-11-01", ...over,
});

/** The decision the pipeline reaches for one permit and these listings. */
function decide(listings: Listing[], description = permit.description) {
  const found = gradePermit({ ...permit, description }, listings, TODAY);
  const match = found.matches.find((m) => m.name === found.businessName);
  const { exclusion } = classifyPermit({ projectType: "tenant_improvement", address: permit.address, description });
  const input: EvaluateInput = {
    permitNumber: "P", address: permit.address, projectType: "tenant_improvement", issueDate: "2026-12-01",
    excluded: exclusion, notRelevant: false, qualified: false, confirmed: false,
    finding: {
      grade: found.grade, served: found.served, businessName: found.businessName,
      phone: match?.phones[0] ?? "", email: "", failed: false, sources: 1, countyAtSuite: false,
      outdated: assessOccupancy(found.grade, match).status === "outdated",
    },
  };
  return evaluate(input).decision;
}

describe("what goes on the call list", () => {
  it("keeps a current listing at the suite", () => {
    expect(decide([listing()])).toBe("call");
  });

  it("sends evidence over a year old to review, not to a call", () => {
    expect(decide([listing({ updatedOn: "2025-08-19" })])).toBe("exception");
  });

  it("still calls when the county holds an account for it at the suite", () => {
    const old = listing({ updatedOn: "2025-08-19" });
    expect(decide([old, listing({ provider: "loudoun", origin: "loudoun", recordId: "2", updatedOn: "2025-08-19" })])).toBe("call");
  });
});

describe("closed businesses", () => {
  const overture = (operating_status: string) =>
    overtureListing(
      {
        id: "1", operating_status, names: { primary: "Invented Clinic" },
        addresses: [{ freeform: "44 Sample Plz Ste 200", locality: "Ashburn", postcode: "20147", region: "VA" }],
        sources: [{ property: "", dataset: "one", license: "x", update_time: "2026-11-01" }],
      },
      read,
    );

  it("drops a place the map data marks permanently closed", () => {
    expect(overture("permanently_closed")).toBeNull();
    expect(overture("open")).not.toBeNull();
  });

  it("drops a deactivated registry entry", () => {
    const entry = (status: string) =>
      nppesListings(
        {
          number: "1", basic: { organization_name: "Invented Clinic", last_updated: "2026-11-01", status },
          addresses: [{ address_1: "44 Sample Plz", address_2: "Ste 200", address_purpose: "LOCATION", city: "Ashburn", state: "VA", postal_code: "20147", telephone_number: "" }],
        },
        read,
      );
    expect(entry("D")).toEqual([]);
    expect(entry("A")).toHaveLength(1);
  });
});

describe("relocated businesses", () => {
  it("does not call one known only from an old listing at the address it left", () => {
    expect(decide([listing({ updatedOn: "2025-05-01" }), listing({ recordId: "2", street: "900 Other Rd", updatedOn: "2026-12-01" })])).toBe("exception");
  });

  it("does not place a business listed only at its new address", () => {
    expect(decide([listing({ street: "900 Other Rd" })])).toBe("waiting");
  });
});

describe("wrong town", () => {
  it("ignores a listing with the same street address in another town", () => {
    expect(decide([listing({ city: "Purcellville", zip: "20132" })])).toBe("waiting");
  });

  it("requires a business's website to name the permit's town", () => {
    const at = (html: string) => statesAddress(html, permit.address, "Ashburn");
    expect(at("<p>44 Sample Plz, Suite 200, Ashburn, VA 20147</p>")).toBe("suite");
    expect(at("<p>44 Sample Plz, Suite 200, Winchester, VA 22601</p>")).toBeNull();
    expect(at("<p>44 Sample Plz, Suite 200</p>")).toBeNull();
  });
});

describe("wrong business type", () => {
  it("drops a permit for a worship space, whoever is listed there", () => {
    expect(decide([listing({ served: "office" })], "New interior worship space tenant layout")).toBe("rejected");
  });

  it("reviews a pet business that a source files as medical", () => {
    expect(decide([listing({ name: "Invented Pet Orthotics" })])).toBe("exception");
    expect(decide([listing({ name: "Invented Petersen Clinic" })])).toBe("call");
  });

  it("rejects a kind of business SiteSignal does not serve", () => {
    expect(decide([listing({ served: "not_served" })])).toBe("rejected");
  });
});
