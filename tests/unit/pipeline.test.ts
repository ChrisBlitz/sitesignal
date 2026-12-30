import { describe, expect, it } from "vitest";
import { fetchFeatures, queryFor, rowsFromFeatures, type Feature } from "@/lib/pipeline/county-service";
import { evaluate, type Decision, type EvaluateInput } from "@/lib/pipeline/evaluate";
import { monthlySupply, type Opportunity } from "@/lib/pipeline/operations";
import { nextPipelineRun } from "@/lib/pipeline/schedule";

const authority = { id: "00000000-0000-4000-8000-000000000001", countyId: "00000000-0000-4000-8000-000000000002" };
const feature = (over: Partial<Feature> = {}): Feature => ({
  PermitNumber: "BLDC-1", PermitType: "Building (Commercial)", PermitStatus: "Issued",
  PermitWorkClass: "Tenant Fit-Up", ADDRESSLINE1: "100", ADDRESSLINE2: "INVENTED", STREETTYPE: "DR",
  PREDIRECTION: "", POSTDIRECTION: "", UNITORSUITE: "230", CITY: "STERLING", DESCRIPTION: "Dental office fit out",
  ISSUEDATE: Date.UTC(2026, 10, 20, 5), SQUAREFEET: 2600, VALUE: 0, ...over,
});
const rows = (...features: Feature[]) => rowsFromFeatures(features, authority);

describe("county map service", () => {
  it("maps a permit to the same shape the spreadsheet upload gives", () => {
    const [row] = rows(feature());
    expect(row).toMatchObject({
      row: 2,
      kind: "import",
      address: "100 INVENTED DR Unit: 230",
      compare: { city: "Sterling", project_type: "tenant_improvement", issue_date: "2026-11-20", applicant: "" },
    });
    expect(row.record).toMatchObject({ _source: "Loudoun County GIS", "Permit Square Feet": "2600" });
    expect(row.record.Address).toBe("100 INVENTED DR Unit: 230\nSterling, VA");
  });

  it("reads the issue date as the county's day, not UTC's", () => {
    expect(rows(feature({ ISSUEDATE: Date.UTC(2026, 10, 21, 3) }))[0].compare.issue_date).toBe("2026-11-20");
  });

  it("leaves out homes, and shared rooms where there are apartments", () => {
    const kinds = rows(
      feature({ PermitNumber: "A", DESCRIPTION: "APARTMENT/1BR-A. Electronic Copy", UNITORSUITE: "101" }),
      feature({ PermitNumber: "B", DESCRIPTION: "Removal and restoration of existing balconies" }),
      feature({ PermitNumber: "C", DESCRIPTION: "1ST FLOOR COMMON AREA" }),
      feature({ PermitNumber: "D", DESCRIPTION: "Dental office on the ground floor" }),
      feature({ PermitNumber: "E", DESCRIPTION: "Lobby refresh", ADDRESSLINE1: "900" }),
    ).map((row) => row.kind);
    expect(kinds).toEqual(["left_out", "left_out", "left_out", "import", "import"]);
  });

  it("marks repeats, and rows it cannot use", () => {
    expect(rows(feature(), feature()).map((r) => r.kind)).toEqual(["import", "repeat"]);
    expect(rows(feature({ PermitNumber: " " }))[0].kind).toBe("invalid");
    expect(rows(feature({ DESCRIPTION: "" }))[0].kind).toBe("invalid");
    expect(rows(feature({ PermitWorkClass: "Sign" }))[0].kind).toBe("left_out");
  });

  it("asks only for commercial building permits since a day", () => {
    expect(queryFor("2026-07-01").get("where")).toContain("PermitType = 'Building (Commercial)'");
    expect(() => queryFor("2026-07-01' OR 1=1")).toThrow();
  });

  const answer = (body: object, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

  it("pages through a long answer", async () => {
    const asked: string[] = [];
    const got = await fetchFeatures("2026-01-01", {
      pauseMs: 0,
      send: ((url: string) => {
        asked.push(new URL(url).searchParams.get("resultOffset")!);
        return answer({ features: [{ attributes: feature() }], exceededTransferLimit: asked.length < 2 });
      }) as typeof fetch,
    });
    expect(got).toHaveLength(2);
    expect(asked).toEqual(["0", "2000"]);
  });

  it.each([
    ["an error status", {}, 503, "answered 503"],
    ["an error inside a success", { error: { code: 400 } }, 200, "unexpected form"],
    ["nothing at all", { features: [] }, 200, "no permits"],
  ])("fails on %s rather than recording an empty collection", async (_, body, status, message) => {
    await expect(
      fetchFeatures("2026-01-01", { send: (() => answer(body, status)) as typeof fetch }),
    ).rejects.toThrow(message);
  });
});

const input: EvaluateInput = {
  permitNumber: "P", address: "1 A St", projectType: "tenant_improvement", issueDate: "2026-01-01",
  excluded: null, notRelevant: false, qualified: false, confirmed: false,
  finding: { grade: "A", served: "medical", businessName: "Invented Dental", phone: "703-555-0100", email: "", failed: false, outdated: false, sources: 1, countyAtSuite: false },
};
const found = (over: Partial<NonNullable<EvaluateInput["finding"]>>) => ({ ...input, finding: { ...input.finding!, ...over } });

describe("qualification check", () => {
  it("never lets a published phone meet the contact requirement", () => {
    const result = evaluate(input);
    expect(result.decision).toBe("call");
    expect(result.requirements.contact).toBe("listing");
    expect(result.requirements.business).toBe("listing");
    expect(Object.values(result.requirements)).not.toContain("person");
    expect(result.publishedOnly).toBe(true);
  });

  it("is qualified only when an admin approved it", () => {
    expect(evaluate({ ...input, qualified: true }).decision).toBe("qualified");
    expect(evaluate({ ...input, confirmed: true }).decision).toBe("call");
  });

  it.each([
    ["an excluded permit", { ...input, excluded: "Business type not served." }, "rejected"],
    ["one set aside", { ...input, notRelevant: true }, "rejected"],
    ["a business not served", found({ served: "not_served" }), "rejected"],
    ["conflicting sources", found({ grade: "C" }), "exception"],
    ["failed research", found({ failed: true, grade: null }), "exception"],
    ["no research yet", { ...input, finding: null }, "waiting"],
    ["no business", found({ grade: "D", businessName: "" }), "waiting"],
    ["no contact", found({ phone: "" }), "waiting"],
    ["a location-only office listing", found({ grade: "B", served: "office" }), "call"],
    ["a location-only unknown kind", found({ grade: "B", served: "unknown" }), "waiting"],
  ] as const)("sorts %s", (_, value, decision) => {
    expect(evaluate(value).decision).toBe(decision);
  });
});

describe("schedule", () => {
  it("runs daily at 10:30 UTC", () => {
    expect(nextPipelineRun(new Date("2026-03-01T09:00:00Z")).toISOString()).toBe("2026-03-01T10:30:00.000Z");
    expect(nextPipelineRun(new Date("2026-03-01T10:30:00Z")).toISOString()).toBe("2026-03-02T10:30:00.000Z");
  });
});

describe("how far the evidence goes", () => {
  const base = { grade: "B" as const, served: "medical" as const, businessName: "Invented Dental", phone: "", email: "", failed: false, outdated: false, sources: 1, countyAtSuite: false };
  const support = (over: Partial<NonNullable<EvaluateInput["finding"]>>) => evaluate({ ...input, finding: { ...base, ...over } }).support;

  it("keeps identity, occupancy and contact apart", () => {
    expect(support({})).toEqual({ identified: true, identity: false, occupancy: false, contact: false });
    expect(support({ sources: 2 })).toEqual({ identified: true, identity: true, occupancy: false, contact: false });
    expect(support({ countyAtSuite: true })).toEqual({ identified: true, identity: true, occupancy: true, contact: false });
    expect(support({ phone: "703-555-0100" }).contact).toBe(true);
    expect(support({ businessName: "" })).toEqual({ identified: false, identity: false, occupancy: false, contact: false });
  });
});

describe("supply by month", () => {
  it("counts an address once, by its furthest permit", () => {
    const none = { identified: false, identity: false, occupancy: false, contact: false };
    const row = (decision: Decision, address: string, month: string) =>
      ({ decision, address, city: "Ashburn", month, support: none }) as Opportunity;
    const months = monthlySupply([
      row("rejected", "1 A St", "2026-09"),
      row("call", "1 A  st", "2026-10"),
      row("waiting", "2 B St", "2026-10"),
    ]);
    const named = { ...row("call", "1 A St", "2026-10"), support: { ...none, identified: true } };
    const plain = row("call", "1 A St", "2026-10");
    expect(monthlySupply([plain, named])[0].identified).toBe(1);
    expect(monthlySupply([named, plain])[0].identified).toBe(1);
    expect(months).toEqual([
      { month: "2026-10", locations: 2, relevant: 2, identified: 0, identity: 0, occupancy: 0, contact: 0, call: 1, qualified: 0 },
    ]);
  });
});
