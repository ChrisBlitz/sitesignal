"use client";

import { DecisionDialog } from "@/components/decision-dialog";
import { Button } from "@/components/ui/button";
import { PROBLEMS } from "@/lib/validation/outreach";
import { openDispute } from "../actions";

/** Reporting a lead as wrong, and what came of it. */
export function Dispute({
  id,
  dispute,
  until,
}: {
  id: string;
  dispute: {
    outcome: "open" | "confirmed" | "rejected";
    reason: string;
    message: string;
    openedOn: string;
  } | null;
  /** The last day it can be reported, or null when it can't. */
  until: string | null;
}) {
  if (!dispute && !until) return null;
  return (
    <section aria-label="Problem with this lead" className="border-t pt-4">
      {dispute ? (
        <>
          <h2 className="text-section font-semibold">
            {dispute.outcome === "open"
              ? "We're reviewing your report"
              : dispute.outcome === "confirmed"
                ? "Dispute confirmed"
                : "Dispute not upheld"}
          </h2>
          <p className="mt-1 wrap-anywhere text-muted-foreground">
            You wrote on {dispute.openedOn}: {dispute.reason}
          </p>
          {dispute.outcome === "confirmed" ? (
            <p className="mt-1">This lead no longer counts toward your guarantee.</p>
          ) : null}
          {dispute.outcome !== "open" ? (
            <p className="mt-1 wrap-anywhere">{dispute.message}</p>
          ) : null}
        </>
      ) : (
        <>
          <p className="text-muted-foreground">
            Something wrong with this lead? You can report it until {until}.
          </p>
          <div className="mt-2">
            <DecisionDialog
              trigger={<Button variant="outline">Report a problem with this lead</Button>}
              title="Report a problem"
              description="We check every report. If the lead is materially wrong, it stops counting toward your guarantee. You can report a lead once."
              confirmLabel="Send report"
              fields={[
                {
                  name: "problem",
                  label: "Kind of problem",
                  type: "select",
                  defaultValue: "other",
                  options: Object.entries(PROBLEMS).map(([value, label]) => ({ value, label })),
                },
                { name: "reason", label: "What is wrong", type: "textarea" },
              ]}
              action={(values) => openDispute(id, values)}
            />
          </div>
        </>
      )}
    </section>
  );
}
