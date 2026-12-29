import { describe, expect, it } from "vitest";
import { classifyPermit, type ClassifyInput } from "@/lib/permits/classify";
import {
  opportunityFor,
  parseQueueFilters,
  selectQueue,
  summarise,
  type OpportunityRow,
} from "@/lib/permits/opportunity";

// Every description and address here is made up.
const classify = (description: string, changes: Partial<ClassifyInput> = {}) =>
  classifyPermit({
    projectType: "interior_alteration",
    address: "1 Invented Way",
    description,
    ...changes,
  });
const fitUp = (description: string, changes: Partial<ClassifyInput> = {}) =>
  classify(description, { projectType: "tenant_improvement", ...changes });

describe("classifying a permit", () => {
  it("calls a named medical or office use relevant, and scores what is known", () => {
    const dental = fitUp("New tenant fit-up for dental office", {
      address: "1 Invented Way Unit: 4",
      squareFeet: "2,500",
    });
    expect(dental).toMatchObject({ class: "relevant", confidence: "high", score: 100 });
    expect(dental.signals.map((s) => s.points)).toEqual([50, 30, 10, 10]);
    expect(dental.fact).toContain("“dental”");
    expect(dental.assumption).toContain("Not verified");
    expect(classify("Add another office space on the first floor")).toMatchObject({
      class: "relevant",
      score: 45,
    });
  });

  it("calls an unnamed new occupant potentially relevant", () => {
    expect(fitUp("tenant fit up")).toMatchObject({ class: "possible", confidence: "medium", score: 30 });
    expect(classify("occupancy only", { projectType: "occupancy_only" })).toMatchObject({
      class: "possible",
      score: 20,
    });
    expect(classify("Tenant buildout")).toMatchObject({ class: "possible", score: 20 });
    expect(classify("Cottage", { projectType: "change_of_use" })).toMatchObject({ class: "possible" });
  });

  it("says when the permit shows too little, including when it says nothing", () => {
    for (const description of ["RENOVATION", "interior demo only.", ""]) {
      expect(classify(description)).toMatchObject({ class: "insufficient", confidence: "low", score: 5 });
    }
    expect(classify("", { projectType: "new_construction" })).toMatchObject({
      class: "insufficient",
      score: 0,
    });
  });

  it.each([
    ["Renovation of dining area and restrooms", "not_served"],
    ["Occupancy for a yoga studio", "not_served"],
    ["Commercial re-roof", "no_tenant_space"],
    ["Expand existing electrical room", "no_tenant_space"],
    ["WHITE BOX SHELL", "no_tenant_yet"],
    ["Adding a demising wall for future two tenants", "no_tenant_yet"],
    ["Cable supports in an existing data center building", "not_commercial"],
    ["Finish the basement of a single-family dwelling", "not_commercial"],
    ["Temporary tent for an event", "not_commercial"],
  ])("excludes %s", (description, reason) => {
    expect(classify(description)).toMatchObject({ class: "excluded", exclusion: reason, score: null });
  });

  it("excludes on the county's structure type, whatever the words say", () => {
    for (const structureType of ["Data Center", "Multi-Family Attached", "Temporary Structure"]) {
      expect(fitUp("New dental office", { structureType })).toMatchObject({
        class: "excluded",
        exclusion: "not_commercial",
      });
    }
  });

  it("handles occupancy only and non-residential new construction", () => {
    expect(classify("Occupancy for a medical practice", { projectType: "occupancy_only" })).toMatchObject({
      class: "relevant",
      score: 70,
    });
    expect(classify("New medical office building", { projectType: "new_construction" })).toMatchObject({
      class: "relevant",
      score: 50,
    });
    expect(classify("New wastewater treatment plant", { projectType: "new_construction" })).toMatchObject({
      class: "excluded",
    });
  });

  it("marks signals that disagree, and scores them lower", () => {
    const garage = classify("Sales office in garage of home being constructed", {
      projectType: "change_of_use",
    });
    expect(garage).toMatchObject({ class: "possible", confidence: "low", score: 40 });
    expect(garage.signals.at(-1)).toEqual({ label: "Signals disagree", points: -20 });
    expect(garage.against.join()).toContain("garage of home");
    expect(fitUp("Dental office beside a restaurant")).toMatchObject({ class: "possible", score: 60 });
  });

  it("doesn't let shell or utility wording exclude a tenant fit-up", () => {
    expect(fitUp("Tenant fit-up with new electrical room")).toMatchObject({ class: "possible" });
    expect(fitUp("Dental fit-up of existing shell space")).toMatchObject({ class: "relevant" });
  });

  it("ignores what a description says there is none of", () => {
    expect(
      classify("No change of use, no construction. Dental office moving in.", { projectType: "occupancy_only" }),
    ).toMatchObject({ class: "relevant" });
    expect(classify("No new work, no cooking", { projectType: "occupancy_only" })).toMatchObject({
      class: "possible",
    });
    expect(fitUp("No construction, moving a dental office in")).toMatchObject({ class: "relevant" });
  });

  it("lists what is missing and gives no points for it", () => {
    const bare = fitUp("tenant fit up", { squareFeet: "0" });
    expect(bare.missing).toEqual([
      "What business will use the space",
      "Square footage",
      "Suite or unit number",
    ]);
    expect(bare.score).toBe(30);
    expect(fitUp("tenant fit up").score).toBe(30);
    expect(fitUp("tenant fit up", { squareFeet: "90000" }).score).toBe(30);
  });

  it("gives the same answer every time", () => {
    const input = "New tenant fit-up for dental office";
    expect(fitUp(input)).toEqual(fitUp(input));
    expect(fitUp(input)).toEqual(fitUp(input));
  });
});

describe("county rows behind a permit", () => {
  const permit = { project_type: "tenant_improvement", address: "1 Invented Way", description: "tenant fit up" };
  const record = (seq: number, sqft: string, needs_review = false, reviewed_at: string | null = null) => ({
    seq,
    needs_review,
    reviewed_at,
    record: { "Permit Square Feet": sqft, "Structure Type": "Other - Public (Commercial)" },
  });

  it("uses the newest settled row and flags one nobody has looked at", () => {
    const open = opportunityFor(permit, [record(1, "1000"), record(2, "90000", true)]);
    expect(open).toMatchObject({ score: 40, countyChanged: true });
    const reviewed = opportunityFor(permit, [record(1, "1000"), record(2, "90000", true, "2026-12-29")]);
    expect(reviewed).toMatchObject({ score: 30, countyChanged: false });
  });
});

describe("the research queue and summary", () => {
  const row = (id: string, description: string, issued: string, status = "new"): OpportunityRow => ({
    id,
    permit_number: id,
    address: "1 Invented Way",
    city: "Ashburn",
    project_type: "tenant_improvement",
    issue_date: issued,
    research_status: status,
    businessName: "",
    identity: null,
    opportunity: opportunityFor(
      { project_type: "tenant_improvement", address: "1 Invented Way", description },
      [],
    ),
  });
  const rows = [
    row("a", "Restaurant fit-up", "2026-11-03"),
    row("b", "tenant fit up", "2026-11-02"),
    row("c", "Dental office", "2026-10-01"),
    row("d", "Restaurant fit-up", "2026-10-02", "in_research"),
  ];
  const ids = (list: OpportunityRow[]) => list.map((r) => r.id).join("");

  it("leaves out excluded permits unless asked, but never one being researched", () => {
    expect(ids(selectQueue(rows, { show: "", sort: "score" }))).toBe("cbd");
    expect(ids(selectQueue(rows, { show: "", sort: "date" }))).toBe("bdc");
    expect(ids(selectQueue(rows, { show: "excluded", sort: "score" }))).toBe("ad");
    expect(ids(selectQueue(rows, { show: "all", sort: "date" }))).toBe("abdc");
  });

  it("reads only the choices it offers", () => {
    expect(parseQueueFilters({ show: "nonsense", sort: "x", page: "-1" })).toEqual({
      show: "",
      sort: "score",
      page: 1,
    });
    expect(parseQueueFilters({ show: "excluded", sort: "date", page: "3" })).toEqual({
      show: "excluded",
      sort: "date",
      page: 3,
    });
  });

  it("adds up", () => {
    const summary = summarise(rows);
    expect(summary.all).toMatchObject({ total: 4, relevant: 1, possible: 1, insufficient: 0, excluded: 2 });
    expect(summary).toMatchObject({ addresses: 1, toResearch: 2 });
    expect(summary.byMonth.map((m) => [m.label, m.total])).toEqual([
      ["2026-10", 2],
      ["2026-11", 2],
    ]);
    expect(summary.exclusions).toEqual([{ reason: "not_served", count: 2 }]);
  });
});
