import { GUARANTEED_LEADS, TARGET_LEADS } from "@/lib/billing/plan";

export { GUARANTEED_LEADS, TARGET_LEADS };

/** `guaranteed` and `extra` are filled; `open` is drawn dashed. */
export type SlotKind = "guaranteed" | "extra" | "open";

function clampCount(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(Math.trunc(value), 0), max);
}

/** Six guaranteed slots, then the four that lead to the target of ten. */
export function guaranteeSlots(delivered: number): { guaranteed: SlotKind[]; extra: SlotKind[] } {
  const filled = clampCount(delivered, TARGET_LEADS);
  return {
    guaranteed: Array.from({ length: GUARANTEED_LEADS }, (_, i) =>
      i < filled ? "guaranteed" : "open",
    ),
    extra: Array.from({ length: TARGET_LEADS - GUARANTEED_LEADS }, (_, i) =>
      i + GUARANTEED_LEADS < filled ? "extra" : "open",
    ),
  };
}

export function countSlots(filled: number, total: number): SlotKind[] {
  const count = clampCount(filled, total);
  return Array.from({ length: total }, (_, i) => (i < count ? "guaranteed" : "open"));
}
