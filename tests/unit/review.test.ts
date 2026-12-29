import { describe, expect, it } from "vitest";
import {
  requirements,
  standingOf,
  suggest,
  viewOf,
  type CompanyMatch,
  type ReviewLead,
} from "@/lib/review/standing";

const lead = (over: Partial<ReviewLead> = {}): ReviewLead => ({
  leadId: "l",
  permitId: "p",
  qualifiedAt: null,
  version: "2026-03-01T00:00:00Z",
  checked: "2026-03-01T00:00:00Z",
  missing: [],
  duplicate: false,
  countyLive: true,
  spots: 0,
  facts: {
    businessName: "Example Practice",
    businessType: "medical_office",
    address: "1 Test Way",
    city: "Testville",
    projectType: "tenant_improvement",
    issueDate: "2026-02-24",
    permitNumber: "T-1",
    addressAt: "2026-03-01T15:00:00Z",
    addressBy: "admin@test.example",
    reason: "Exam rooms.",
    evidenceSource: "permit_record",
    evidenceDetail: "Plans",
    evidenceAt: null,
    evidenceBy: null,
    askFor: "Office manager",
    contacts: [],
  },
  concerns: [],
  companies: [],
  ...over,
});

const concern = (reviewedAt: string | null) => ({
  kind: "county_changed",
  signature: "1",
  detail: "Changed",
  reviewedBy: reviewedAt && "admin@test.example",
  reviewedAt,
  note: null,
});

const company = (name: string, over: Partial<CompanyMatch> = {}): CompanyMatch => ({
  company_id: name,
  name,
  counties: ["Loudoun"],
  specialties: ["medical"],
  problem: null,
  assignment_id: null,
  delivered_at: null,
  delivered_leads: 0,
  waiting_leads: 0,
  days_left: 10,
  ...over,
});

describe("where a lead stands", () => {
  it("is shown in one list, a concern first", () => {
    expect(viewOf(lead())).toBe("ready");
    expect(viewOf(lead({ missing: ["contact"] }))).toBe("missing");
    expect(viewOf(lead({ qualifiedAt: "2026-03-02", spots: 2 }))).toBe("match");
    expect(viewOf(lead({ qualifiedAt: "2026-03-02", spots: 3 }))).toBeNull();
    expect(viewOf(lead({ concerns: [concern(null)] }))).toBe("review");
    expect(viewOf(lead({ qualifiedAt: "2026-03-02", spots: 3, duplicate: true }))).toBe("review");
    expect(viewOf(lead({ concerns: [concern("2026-03-02T00:00:00Z")] }))).toBe("ready");
  });

  it("is never qualified until someone approves it", () => {
    expect(standingOf(lead())).toBe("awaiting_review");
    expect(standingOf(lead({ missing: ["askFor"] }))).toBe("not_qualified");
    expect(standingOf(lead({ duplicate: true }))).toBe("not_qualified");
    expect(standingOf(lead({ qualifiedAt: "2026-03-02" }))).toBe("qualified");
  });
});

describe("requirements", () => {
  it("lists all nine, met as the database says, with what backs each", () => {
    const all = requirements(lead({ missing: ["opportunity", "contact"] }));
    expect(all).toHaveLength(9);
    expect(all.filter((r) => !r.met).map((r) => r.key)).toEqual(["opportunity", "contact"]);
    expect(all.find((r) => r.key === "address")!.evidence).toBe(
      "1 Test Way, Testville. Confirmed Mar 1, 2026 by admin@test.example",
    );
    expect(all.find((r) => r.key === "opportunity")!.evidence).toBe(
      "Exam rooms. Permit record. Plans. Not confirmed",
    );
    expect(all.find((r) => r.key === "contact")!.evidence).toBe("No verified phone or email");
    expect(all.find((r) => r.key === "opportunity")!.hint).toBe("Add evidence and confirm it");
  });
});

describe("suggested companies", () => {
  it("are eligible, fewest leads first, then least time left, one per open spot", () => {
    const companies = [
      company("Busy", { delivered_leads: 4, waiting_leads: 1 }),
      company("Later", { days_left: 20 }),
      company("Sooner", { days_left: 3 }),
      company("Blocked", { problem: "company_blocked" }),
      company("Some", { delivered_leads: 1 }),
    ];
    expect(suggest(lead({ companies })).map((c) => c.name)).toEqual(["Sooner", "Later", "Some"]);
    expect(suggest(lead({ companies, spots: 2 })).map((c) => c.name)).toEqual(["Sooner"]);
    expect(suggest(lead({ companies, spots: 3 }))).toEqual([]);
    expect(suggest(lead({ companies: [companies[3]] }))).toEqual([]);
  });
});
