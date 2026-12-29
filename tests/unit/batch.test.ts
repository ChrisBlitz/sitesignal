import { describe, expect, it } from "vitest";
import { acrossFiles, type BatchRow } from "@/lib/permits/batch";

const row = (permitNumber: string, outcome: string, fingerprint = "a"): BatchRow => ({
  permitNumber,
  outcome,
  problems: [],
  fingerprint,
});
const outcomes = (...files: BatchRow[][]) =>
  acrossFiles(files.map((rows, index) => ({ name: `${index + 1}.xlsx`, rows }))).map((found) => found.outcome);

describe("a permit in more than one of the chosen county files", () => {
  it("is saved once when both files hold the same row", () => {
    expect(outcomes([row("B-1", "ready")], [row("b-1 ", "ready"), row("B-2", "ready")])).toEqual([
      "ready",
      "duplicate",
      "ready",
    ]);
  });

  it("is flagged when a later file holds a different row", () => {
    const [, second] = acrossFiles([
      { name: "1.xlsx", rows: [row("B-1", "ready")] },
      { name: "2.xlsx", rows: [row("B-1", "ready", "b")] },
    ]);
    expect(second).toMatchObject({ outcome: "changed", file: "2.xlsx" });
    expect(second?.problems[0]).toContain("1.xlsx");
  });

  it("flags an identical change to a saved permit only once", () => {
    expect(outcomes([row("B-1", "changed")], [row("B-1", "changed")])).toEqual(["changed", "awaiting_review"]);
  });

  it("leaves rows that save nothing as they were", () => {
    expect(outcomes([row("", "invalid"), row("B-1", "duplicate")], [row("", "invalid"), row("B-1", "ready")])).toEqual([
      "invalid",
      "duplicate",
      "invalid",
      "ready",
    ]);
  });
});
