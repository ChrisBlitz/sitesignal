/** How a sent report fared, from everything the provider has said about it. Worst news wins. */
export const DELIVERY = {
  complained: { label: "Marked as spam", shape: "solid", tone: "error" },
  bounced: { label: "Bounced", shape: "solid", tone: "error" },
  failed: { label: "Not delivered", shape: "solid", tone: "error" },
  suppressed: { label: "Not delivered", shape: "solid", tone: "error" },
  delivered: { label: "Delivered", shape: "solid", tone: "success" },
  delayed: { label: "Delayed", shape: "half", tone: "warning" },
  accepted: { label: "Accepted", shape: "half", tone: "teal" },
} as const;

export type Delivery = keyof typeof DELIVERY;

const ORDER = Object.keys(DELIVERY) as Delivery[];

export function deliveryOf(kinds: string[]): Delivery {
  return ORDER.find((kind) => kinds.includes(kind)) ?? "accepted";
}
