import { describe, expect, it } from "vitest";
import { LEAD_STATUSES, PERMIT_STATUSES, RESEARCH_STATUSES, type MarkStyle } from "@/lib/ui/statuses";

describe("status marks", () => {
  it("keeps the handoff's order for outreach statuses", () => {
    expect(Object.values(LEAD_STATUSES).map((status) => status.label)).toEqual([
      "Not contacted",
      "Contacted",
      "Responded",
      "Interested",
      "Quote requested",
      "Won",
      "Lost",
      "Not a fit",
    ]);
  });

  it.each([
    ["outreach", LEAD_STATUSES],
    ["research", RESEARCH_STATUSES],
    ["permit", PERMIT_STATUSES],
  ])("gives every %s status its own mark, not color alone", (_name, statuses) => {
    const marks = Object.values<MarkStyle>(statuses).map((s) => `${s.shape}-${s.tone}`);
    expect(new Set(marks).size).toBe(marks.length);
  });
});
