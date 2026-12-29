import { describe, expect, it } from "vitest";
import { assessmentSchema, holdsContact, numbersSchema, recordSchema } from "@/lib/validation/verification";
import {
  isRelevant,
  latestOf,
  measures,
  missing,
  nextAction,
  statusOf,
  type Dimension,
  type Outcome,
} from "@/lib/verification/status";

const PLAIN = "1 Test Street, Ashburn";
const SUITE = "1 Test Street Suite 100, Ashburn";

let seq = 0;
const record = (dimension: Dimension | "queued", outcome: Outcome | "added", address = PLAIN) => ({
  seq: ++seq,
  dimension,
  outcome,
  checked_address: address,
});
const confirmed = (address: string, ...dimensions: Dimension[]) =>
  dimensions.map((d) => record(d, "confirmed", address));

describe("verification status", () => {
  it("is not started until something is recorded", () => {
    expect(statusOf([], PLAIN)).toBe("not_started");
    expect(statusOf([record("queued", "added")], PLAIN)).toBe("not_started");
  });

  it("keeps a source apart from a person's answer", () => {
    expect(statusOf([record("business", "supported"), record("contact", "supported")], PLAIN)).toBe("researching");
  });

  it.each([
    [["business"], "business_confirmed"],
    [["contact"], "partially_confirmed"],
    [["business", "contact"], "partially_confirmed"],
    [["business", "address", "occupancy"], "location_confirmed"],
    [["business", "address", "occupancy", "contact"], "contact_confirmed"],
    [["business", "address", "occupancy", "contact", "opportunity"], "opportunity_confirmed"],
  ] as [Dimension[], string][])("with %j confirmed is %s", (dimensions, status) => {
    expect(statusOf(confirmed(PLAIN, ...dimensions), PLAIN)).toBe(status);
  });

  it("needs the suite too where the address names one", () => {
    const without = confirmed(SUITE, "business", "address", "occupancy");
    expect(statusOf(without, SUITE)).toBe("partially_confirmed");
    expect(statusOf([...without, record("suite", "confirmed", SUITE)], SUITE)).toBe("location_confirmed");
    expect(missing(without, SUITE)).toContain("Suite or unit");
    expect(missing([], PLAIN)).not.toContain("Suite or unit");
  });

  it("shows a suite disagreement rather than settling it", () => {
    const rows = [...confirmed(SUITE, "business", "address", "occupancy"), record("suite", "conflicting", SUITE)];
    expect(statusOf(rows, SUITE)).toBe("conflicting");
    expect(nextAction(rows, SUITE, true)).toContain("Don't pick a side");
  });

  it("takes the newest record of each thing", () => {
    const rows = [record("business", "conflicting"), record("business", "confirmed")];
    expect(statusOf(rows, PLAIN)).toBe("business_confirmed");
    expect(statusOf(rows.toReversed(), PLAIN)).toBe("business_confirmed");
  });

  it("is rejected when the business or its occupancy is", () => {
    for (const dimension of ["business", "occupancy"] as const) {
      expect(statusOf([record("contact", "confirmed"), record(dimension, "rejected")], PLAIN)).toBe("rejected");
    }
  });

  it("is unable to verify only when nothing else came of it", () => {
    expect(statusOf([record("business", "unable"), record("contact", "unable")], PLAIN)).toBe("unable");
    expect(statusOf([record("business", "unable"), record("contact", "supported")], PLAIN)).toBe("researching");
  });

  it("stops counting what was checked against an earlier address", () => {
    const rows = confirmed(PLAIN, "business", "address");
    expect(statusOf(rows, "2 Test Street, Ashburn")).toBe("not_started");
    expect(latestOf(rows, "2 Test Street, Ashburn")).toEqual({});
  });
});

describe("sample results", () => {
  it("counts only what is recorded", () => {
    const rows = [
      { status: "not_started" as const, latest: {}, address: PLAIN, businessName: "", hasContact: false, tags: [], qualified: false, assignable: false },
      {
        status: "contact_confirmed" as const,
        latest: latestOf(confirmed(PLAIN, "business", "address", "occupancy", "contact"), PLAIN),
        address: PLAIN,
        businessName: "Test Dental",
        hasContact: true,
        tags: ["medical_office"],
        qualified: false,
        assignable: false,
      },
    ];
    const results = Object.fromEntries(measures(rows).map((m) => [m.label, m.value]));
    expect(results).toMatchObject({
      Selected: 2,
      "Location confirmed": 1,
      "Contact verified by a person": 1,
      "Commercially relevant": 1,
      "Suite confirmed": 0,
      Qualified: 0,
      Assignable: 0,
    });
  });

  it("lets a judgement against outweigh one for", () => {
    expect(isRelevant(["recurring_office"])).toBe(true);
    expect(isRelevant(["recurring_office", "outside_area"])).toBe(false);
    expect(isRelevant(["uncertain"])).toBe(false);
  });
});

describe("what may be recorded", () => {
  const base = { dimension: "business", outcome: "confirmed", method: "phone_conversation", spokeWith: "Front desk", nameSeen: "Test Dental", observedOn: "2026-01-05" };
  const failing = (change: object) =>
    recordSchema.safeParse({ ...base, ...change }).error?.issues.map((i) => String(i.path[0]));

  it("accepts a person's confirmation", () => {
    expect(recordSchema.safeParse(base).success).toBe(true);
  });

  it.each([
    [{ method: "public_source", sourceUrl: "https://example.com" }, "outcome"],
    [{ spokeWith: "" }, "spokeWith"],
    [{ method: "other_human" }, "note"],
    [{ outcome: "conflicting" }, "note"],
    [{ outcome: "supported", method: "public_source" }, "sourceUrl"],
    [{ nameSeen: "" }, "nameSeen"],
    [{ dimension: "contact" }, "contactType"],
    [{ note: "Call (703) 555-0112" }, "note"],
    [{ spokeWith: "jo@example.com" }, "spokeWith"],
  ])("refuses %j", (change, field) => {
    expect(failing(change)).toContain(field);
  });

  it("finds contacts in text and leaves addresses and dates alone", () => {
    for (const text of ["703-555-0112", "+1 703.555.0112", "(703)555-0112", "7035550112", "write a@b.co"]) {
      expect(holdsContact(text), text).toBe(true);
    }
    for (const text of ["43000 Test Drive, Suite 100", "2026-01-05", "BLDC-2001-000001", "https://example.com/article/123456789"]) {
      expect(holdsContact(text), text).toBe(false);
    }
  });

  it("needs a judgement and a reason", () => {
    expect(assessmentSchema.safeParse({ tags: [], rationale: "Seen", source: "researcher" }).success).toBe(false);
    expect(assessmentSchema.safeParse({ tags: ["uncertain"], rationale: " ", source: "researcher" }).success).toBe(false);
  });

  it("splits permit numbers on lines and commas", () => {
    expect(numbersSchema.parse("A-1\nA-2, A-1;A-3 ")).toEqual(["A-1", "A-2", "A-3"]);
    expect(numbersSchema.safeParse("  ").success).toBe(false);
  });
});
