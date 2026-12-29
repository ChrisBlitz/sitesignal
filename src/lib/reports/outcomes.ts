import type { MarkStyle } from "@/lib/ui/statuses";
import type { Outcome } from "./job";

/** What the job did about one company, as an admin is told it. */
export const OUTCOMES: Record<Outcome, MarkStyle> = {
  sent: { label: "Sent", shape: "solid", tone: "success" },
  unconfirmed: { label: "Send unconfirmed", shape: "solid", tone: "warning" },
  held: { label: "Needs you", shape: "solid", tone: "warning" },
  refused: { label: "Refused by email service", shape: "solid", tone: "error" },
  gave_up: { label: "Stopped trying", shape: "solid", tone: "error" },
  error: { label: "Couldn't run", shape: "solid", tone: "error" },
  not_allowed: { label: "Address not allowed here", shape: "hollow", tone: "neutral" },
  deferred: { label: "Left for next run", shape: "half", tone: "warning" },
  nothing: { label: "No leads to send", shape: "dashed", tone: "neutral" },
};
