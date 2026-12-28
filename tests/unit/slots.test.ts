import { describe, expect, it } from "vitest";
import { countSlots, guaranteeSlots } from "@/lib/ui/slots";

const filled = (kinds: string[]) => kinds.filter((kind) => kind !== "open").length;

describe("guaranteeSlots", () => {
  it("always draws six guaranteed slots and four toward the target", () => {
    const slots = guaranteeSlots(0);
    expect(slots.guaranteed).toHaveLength(6);
    expect(slots.extra).toHaveLength(4);
    expect(filled([...slots.guaranteed, ...slots.extra])).toBe(0);
  });

  it("fills the guaranteed slots first, then marks the rest as extra", () => {
    const slots = guaranteeSlots(8);
    expect(slots.guaranteed).toEqual(Array(6).fill("guaranteed"));
    expect(slots.extra).toEqual(["extra", "extra", "open", "open"]);
  });

  it("never overflows or goes negative", () => {
    expect(filled(guaranteeSlots(25).extra)).toBe(4);
    expect(filled(guaranteeSlots(-3).guaranteed)).toBe(0);
    expect(filled(guaranteeSlots(Number.NaN).guaranteed)).toBe(0);
  });
});

describe("countSlots", () => {
  it("fills from the left", () => {
    expect(countSlots(2, 3)).toEqual(["guaranteed", "guaranteed", "open"]);
    expect(countSlots(5, 3)).toHaveLength(3);
  });
});
