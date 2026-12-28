import { describe, expect, it } from "vitest";
import {
  BLANK_DRAFT,
  earlyWatchSchema,
  editContactValue,
  editEvidence,
  effectiveDraft,
  leadSchema,
  reasonSchema,
  renameBusiness,
  toQualification,
  type LeadDraft,
} from "../../src/lib/validation/lead";
import { canQualify, qualificationChecklist } from "../../src/lib/validation/qualification";
import { isBlank } from "../../src/lib/validation/text";

const permit = {
  address: "1 Test Way",
  projectType: "tenant_improvement" as const,
  issueDate: "2026-01-05",
  permitNumber: "T-1",
};

/** A draft as it comes back from the database: everything confirmed. */
const saved: LeadDraft = {
  ...BLANK_DRAFT,
  businessName: "Example Dental",
  businessType: "dental_office",
  addressConfirmation: "keep",
  askForTitle: "Office manager",
  reason: "Moving into a fitted-out suite.",
  evidenceSource: "permit_record",
  evidenceDetail: "Tenant fit-out for a dental office.",
  evidenceConfirmation: "keep",
  contacts: {
    phone: { value: "703-555-0100", state: "verified", sourceUrl: "", confirmation: "keep" },
    email: { value: "front@example.test", state: "not_researched", sourceUrl: "", confirmation: "keep" },
  },
};

const state = (draft: LeadDraft) => {
  const now = effectiveDraft(draft, saved);
  return [now.addressConfirmation, now.evidenceConfirmation, now.contacts.phone.state];
};

describe("changes to a saved draft", () => {
  it("keep every confirmation when nothing they are about changes", () => {
    expect(state({ ...saved, askForTitle: "Practice manager" })).toEqual(["keep", "keep", "verified"]);
    expect(state(renameBusiness(saved, "  example   DENTAL "))).toEqual(["keep", "keep", "verified"]);
  });

  it("drop all of them for a different business", () => {
    expect(state(renameBusiness(saved, "Other Dental"))).toEqual(["none", "none", "not_researched"]);
  });

  it("bring saved confirmations back when a rename is undone", () => {
    const undone = renameBusiness(renameBusiness(saved, "Example Denta"), "Example Dental");
    expect(state(undone)).toEqual(["keep", "keep", "verified"]);
  });

  it("drop one made in the form as soon as its fact changes", () => {
    const fresh: LeadDraft = { ...saved, addressConfirmation: "now", evidenceConfirmation: "now" };
    const renamed = renameBusiness(renameBusiness(fresh, "Other"), "Example Dental");
    expect([renamed.addressConfirmation, renamed.evidenceConfirmation]).toEqual(["none", "none"]);
  });

  it("drop only the changed contact's check", () => {
    const changed = effectiveDraft(editContactValue(saved, "phone", "703-555-0199"), saved);
    expect(changed.contacts.phone.state).toBe("not_researched");
    expect(changed.addressConfirmation).toBe("keep");
    const other = effectiveDraft(editContactValue(saved, "email", "new@example.test"), saved);
    expect(other.contacts.phone.state).toBe("verified");
  });

  it("drop the evidence confirmation when the reason changes", () => {
    expect(state(editEvidence(saved, { reason: "Something else." }))).toEqual([
      "keep",
      "none",
      "verified",
    ]);
  });
});

describe("the checklist for a draft", () => {
  it("is complete with a job title and no named person", () => {
    expect(canQualify(toQualification(saved, permit))).toBe(true);
  });

  it("needs a verified phone or email, not merely a value", () => {
    const draft: LeadDraft = {
      ...saved,
      contacts: {
        ...saved.contacts,
        phone: { ...saved.contacts.phone, state: "not_researched" },
      },
    };
    const open = qualificationChecklist(toQualification(draft, permit)).filter((r) => !r.met);
    expect(open.map((r) => r.key)).toEqual(["contact"]);
  });
});

const problems = (change: Partial<LeadDraft>) => {
  const result = leadSchema.safeParse({ ...saved, ...change });
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
};
const phone = (value: string, state: LeadDraft["contacts"]["phone"]["state"], sourceUrl = "") => ({
  contacts: { ...saved.contacts, phone: { value, state, sourceUrl, confirmation: "now" as const } },
});

describe("draft validation", () => {
  it("accepts an empty draft", () => {
    expect(leadSchema.safeParse(BLANK_DRAFT).success).toBe(true);
  });

  it("refuses confirmations of nothing", () => {
    expect(problems({ businessName: " " })).toEqual(
      expect.arrayContaining(["addressConfirmation", "contacts.phone.state"]),
    );
    expect(problems({ evidenceDetail: "" })).toEqual(["evidenceConfirmation"]);
  });

  it("refuses evidence confirmed before the business is named", () => {
    expect(problems({ businessName: "", addressConfirmation: "none", contacts: BLANK_DRAFT.contacts })).toEqual([
      "evidenceConfirmation",
    ]);
  });

  it("refuses a malformed or missing contact value", () => {
    expect(problems(phone("12345", "not_researched"))).toEqual(["contacts.phone.value"]);
    expect(problems(phone("", "failed"))).toEqual(["contacts.phone.value"]);
    expect(problems(phone("", "unavailable"))).toEqual([]);
  });

  it("accepts only web addresses as where a contact was found", () => {
    expect(problems(phone("703-555-0100", "verified", "javascript:alert(1)"))).toEqual([
      "contacts.phone.sourceUrl",
    ]);
    expect(problems(phone("703-555-0100", "verified", "https://example.org/contact"))).toEqual([]);
  });

  it("requires a source for an optional detail, except the opening window", () => {
    const details = {
      ...BLANK_DRAFT.details,
      squareFootage: { value: "2,000", source: "" as const },
      openingWindow: { value: "Spring 2027", source: "" as const },
    };
    expect(problems({ details })).toEqual(["details.squareFootage.source"]);
  });
});

describe("Early Watch details", () => {
  const schema = earlyWatchSchema("2026-12-28");
  const values = { waitingReason: "Tenant not named", estimatedOpening: "", recheckOn: "2026-12-28" };

  it("needs a reason and a date that hasn't passed; the estimate is optional", () => {
    expect(schema.safeParse(values).success).toBe(true);
    for (const bad of [
      { waitingReason: "  " },
      { recheckOn: "" },
      { recheckOn: "2026-12-27" },
      { recheckOn: "2026-02-30" },
    ]) {
      expect(schema.safeParse({ ...values, ...bad }).success).toBe(false);
    }
  });
});

describe("invisible characters", () => {
  const invisible = ["\u200b", "\u200d\u2060", "\u00a0", "\u3164", "\u00ad", "\u{e0041}", " \t\n"];

  it.each(invisible)("does not count %j as text", (value) => {
    expect(isBlank(value)).toBe(true);
    expect(reasonSchema.safeParse({ reason: value }).success).toBe(false);
    expect(
      earlyWatchSchema("2026-12-28").safeParse({
        waitingReason: value,
        estimatedOpening: "",
        recheckOn: "2027-01-01",
      }).success,
    ).toBe(false);
  });

  it("keeps real text that holds them, and refuses them alone in a draft field", () => {
    expect(isBlank("a\u200bb")).toBe(false);
    expect(leadSchema.safeParse(BLANK_DRAFT).success).toBe(true);
    for (const field of ["businessName", "askForTitle", "reason", "evidenceDetail"] as const) {
      expect(leadSchema.safeParse({ ...BLANK_DRAFT, [field]: "\u200b" }).success, field).toBe(false);
    }
  });
});
