import { describe, expect, it } from "vitest";
import {
  ineligibility,
  ineligibilityText,
  type MatchCompany,
  type MatchLead,
} from "@/lib/matching/eligibility";
import { specialtyFor } from "@/lib/domain";

const lead: MatchLead = {
  businessType: "business_center",
  countyId: "loudoun",
  countyLive: true,
  qualified: true,
  invalidated: false,
  assignedCompanyIds: ["a", "b"],
};
const company: MatchCompany = {
  id: "c",
  countyIds: ["loudoun"],
  specialties: ["office"],
  access: "active",
  reportsSentThisPeriod: 0,
};

describe("matching", () => {
  it("allows a third company", () => {
    expect(ineligibility(lead, company)).toBeNull();
    expect(ineligibility(lead, { ...company, access: "grace", reportsSentThisPeriod: 1 })).toBeNull();
  });

  it("refuses a fourth company and a repeat", () => {
    expect(ineligibility({ ...lead, assignedCompanyIds: ["a", "b", "d"] }, company)).toBe("lead_full");
    expect(ineligibility({ ...lead, assignedCompanyIds: ["c"] }, company)).toBe("already_assigned");
  });

  it("refuses unqualified and invalidated leads", () => {
    expect(ineligibility({ ...lead, qualified: false }, company)).toBe("lead_not_qualified");
    expect(ineligibility({ ...lead, invalidated: true }, company)).toBe("lead_not_qualified");
  });

  it.each<[Partial<MatchCompany>, string]>([
    [{ countyIds: ["fairfax"] }, "outside_service_area"],
    [{ access: "paused" }, "no_subscription"],
    [{ access: "none" }, "no_subscription"],
    [{ specialties: ["medical"] }, "wrong_specialty"],
    [{ reportsSentThisPeriod: 2 }, "reports_sent"],
  ])("refuses %o as %s", (change, reason) => {
    expect(ineligibility(lead, { ...company, ...change })).toBe(reason);
  });

  it("never assigns a lead from a county that hasn't launched", () => {
    const fairfax = { ...lead, countyId: "fairfax", countyLive: false };
    expect(ineligibility(fairfax, { ...company, countyIds: ["fairfax"] })).toBe("county_not_live");
    expect(ineligibilityText("county_not_live", fairfax)).toBe("County isn't live yet");
  });

  it("shows the reasons in the order the design does", () => {
    expect(ineligibility(lead, { ...company, countyIds: [], access: "paused" })).toBe(
      "outside_service_area",
    );
    expect(ineligibility(lead, { ...company, access: "paused", specialties: ["medical"] })).toBe(
      "no_subscription",
    );
  });

  it("sends medical and dental to medical cleaners, the rest to office cleaners", () => {
    expect(specialtyFor("medical_office")).toBe("medical");
    expect(specialtyFor("dental_office")).toBe("medical");
    expect(specialtyFor("professional_office")).toBe("office");
    expect(specialtyFor("business_center")).toBe("office");
    expect(ineligibilityText("wrong_specialty", { businessType: "dental_office" })).toBe(
      "Doesn't do medical cleaning",
    );
  });
});
