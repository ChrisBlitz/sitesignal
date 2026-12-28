import { describe, expect, it } from "vitest";
import { isValidContactValue, withContactValue, type Contact } from "@/lib/validation/contact";
import {
  canQualify,
  editOpportunity,
  withBusinessName,
  qualificationChecklist,
  type QualificationInput,
} from "@/lib/validation/qualification";

const phone: Contact = {
  type: "phone",
  value: "703-555-0112",
  state: "verified",
  method: "phone_call",
  verifiedAt: "2026-12-18T15:00:00Z",
  verifiedBy: "researcher-1",
};
const email: Contact = {
  ...phone,
  type: "email",
  value: "office@ashburnmedical.example",
  method: "email_reply",
};

const complete: QualificationInput = {
  businessName: "Ashburn Medical Associates",
  businessType: "medical_office",
  address: "2210 Tilbury Exchange Dr, Suite 300, Ashburn, VA",
  addressConfirmed: true,
  projectType: "tenant_improvement",
  permitIssueDate: "2026-12-14",
  permitNumber: "SMP-2026-1187",
  opportunity: {
    reason: "Exam rooms need nightly cleaning.",
    evidenceSource: "Permit",
    evidenceDetail: "12 exam rooms",
    confirmed: true,
  },
  contacts: [phone],
  askForTitle: "Practice manager",
};

const open = (input: QualificationInput) =>
  qualificationChecklist(input)
    .filter((r) => !r.met)
    .map((r) => r.key);

describe("the nine requirements", () => {
  it("passes a complete lead with no person's name and no optional details", () => {
    expect(qualificationChecklist(complete)).toHaveLength(9);
    expect(canQualify(complete)).toBe(true);
  });

  it.each<[string, Partial<QualificationInput>]>([
    ["business", { businessName: "  " }],
    ["businessType", { businessType: null }],
    ["address", { address: "" }],
    ["address", { addressConfirmed: false }],
    ["projectType", { projectType: null }],
    ["issueDate", { permitIssueDate: null }],
    ["issueDate", { permitIssueDate: "2026-02-30" }],
    ["permitNumber", { permitNumber: "" }],
    ["opportunity", { opportunity: { ...complete.opportunity, reason: "" } }],
    ["opportunity", { opportunity: { ...complete.opportunity, evidenceSource: "" } }],
    ["opportunity", { opportunity: { ...complete.opportunity, evidenceDetail: " " } }],
    ["opportunity", { opportunity: { ...complete.opportunity, confirmed: false } }],
    ["contact", { contacts: [] }],
    ["askFor", { askForTitle: "" }],
  ])("fails only %s when it is missing (%o)", (key, change) => {
    const input = { ...complete, ...change };
    expect(open(input)).toEqual([key]);
    expect(canQualify(input)).toBe(false);
  });
});

describe("working business contact", () => {
  it("accepts a phone alone or an email alone", () => {
    expect(canQualify({ ...complete, contacts: [phone] })).toBe(true);
    expect(canQualify({ ...complete, contacts: [email] })).toBe(true);
  });

  it("accepts one verified contact beside a failed one", () => {
    expect(canQualify({ ...complete, contacts: [{ ...phone, state: "failed" }, email] })).toBe(true);
  });

  it.each<[string, Partial<Contact>]>([
    ["only listed on a website", { method: "website_listing" }],
    ["confirmed the wrong way", { method: "email_reply" }],
    ["not researched", { state: "not_researched" }],
    ["unavailable", { state: "unavailable" }],
    ["failed", { state: "failed" }],
    ["without a date", { verifiedAt: null }],
    ["without a researcher", { verifiedBy: null }],
    ["not a real number", { value: "555-01" }],
  ])("rejects a phone that is %s", (_label, change) => {
    expect(open({ ...complete, contacts: [{ ...phone, ...change }] })).toEqual(["contact"]);
  });

  it("checks the shape of values", () => {
    expect(isValidContactValue("phone", "(703) 555-0112")).toBe(true);
    expect(isValidContactValue("phone", "+1 703 555 0112")).toBe(true);
    expect(isValidContactValue("phone", "call 703-555-0112")).toBe(false);
    expect(isValidContactValue("email", "office@")).toBe(false);
  });

  it("forgets the verification when the value changes, but not when only spacing does", () => {
    expect(withContactValue(phone, "703-555-0199")).toMatchObject({
      state: "not_researched",
      method: null,
      verifiedAt: null,
      verifiedBy: null,
    });
    expect(withContactValue(phone, " 703-555-0112 ").state).toBe("verified");
  });
});

describe("cleaning opportunity", () => {
  it("has no minimum length once the evidence is confirmed", () => {
    const opportunity = { reason: "New.", evidenceSource: "Call", evidenceDetail: "Yes", confirmed: true };
    expect(canQualify({ ...complete, opportunity })).toBe(true);
  });

  it.each(["reason", "evidenceSource", "evidenceDetail"] as const)(
    "clears the confirmation when the %s is edited",
    (field) => {
      const edited = editOpportunity(complete.opportunity, { [field]: "Changed" });
      expect(edited.confirmed).toBe(false);
      expect(canQualify({ ...complete, opportunity: edited })).toBe(false);
    },
  );

  it("keeps the confirmation when nothing changed", () => {
    const same = editOpportunity(complete.opportunity, { reason: complete.opportunity.reason });
    expect(same.confirmed).toBe(true);
  });
});

describe("phone extensions", () => {
  it.each(["703-555-0112 ext. 4", "703-555-0112 x4", "(703) 555-0112, extension 204", "+1 703 555 0112 Ext 9"])(
    "accepts %s",
    (value) => {
      expect(isValidContactValue("phone", value)).toBe(true);
    },
  );

  it.each(["555-0112 ext. 4", "703-555-0112 ext.", "703-555-0112 call after 4", "ext. 4"])(
    "refuses %s",
    (value) => {
      expect(isValidContactValue("phone", value)).toBe(false);
    },
  );
});

describe("changing the business name", () => {
  const both: QualificationInput = { ...complete, contacts: [phone, email] };

  it("clears everything that was checked for the old business", () => {
    const next = withBusinessName(both, "Riverside Dental");
    expect(next.addressConfirmed).toBe(false);
    expect(next.opportunity.confirmed).toBe(false);
    expect(next.contacts.map((c) => [c.value, c.state, c.method, c.verifiedAt, c.verifiedBy])).toEqual([
      [phone.value, "not_researched", null, null, null],
      [email.value, "not_researched", null, null, null],
    ]);
    expect(open(next)).toEqual(["address", "opportunity", "contact"]);
  });

  it("keeps the checks when only capitals or spacing change", () => {
    const next = withBusinessName(both, "  ashburn medical   ASSOCIATES ");
    expect(canQualify(next)).toBe(true);
  });
});
