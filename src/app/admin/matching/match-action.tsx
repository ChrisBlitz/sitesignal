"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { BusinessType } from "@/lib/domain";
import { assignLead, removeAssignment, type MatchResult } from "./actions";

/**
 * Assign, Remove or why neither. One component for all three, so its message and
 * the keyboard focus stay put when the row changes.
 */
export function MatchAction({
  lead,
  company,
  assignmentId,
  sent,
  refusal,
}: {
  lead: { id: string; seen: string; businessType: BusinessType };
  company: { id: string; name: string };
  assignmentId: string | null;
  /** When it was sent to this company, already formatted. */
  sent: string | null;
  refusal: string | null;
}) {
  const [result, setResult] = useState<MatchResult | null>(null);
  const [pending, startTransition] = useTransition();
  const removing = assignmentId !== null;

  function run() {
    if (pending) return;
    setResult(null);
    startTransition(async () => {
      setResult(
        assignmentId
          ? await removeAssignment({ assignmentId })
          : await assignLead({
              leadId: lead.id,
              companyId: company.id,
              seen: lead.seen,
              businessType: lead.businessType,
            }),
      );
    });
  }

  return (
    <span className="inline-flex flex-col items-end gap-1 phone:items-start">
      {sent ? (
        <span className="text-muted-foreground">Sent {sent}</span>
      ) : !removing && refusal ? (
        <span className="text-muted-foreground">{refusal}</span>
      ) : (
        <Button
          variant="outline"
          // Not disabled while saving: that would drop the keyboard focus.
          aria-disabled={pending || undefined}
          aria-label={
            removing ? `Remove ${company.name}` : `Assign to ${company.name}`
          }
          onClick={run}
        >
          {pending ? "Saving…" : removing ? "Remove" : "Assign"}
        </Button>
      )}
      <span role="status" className="sr-only">
        {result && "done" in result
          ? result.done === "assigned"
            ? `Assigned to ${company.name}.`
            : `Removed from ${company.name}.`
          : ""}
      </span>
      {result && "error" in result ? (
        <span role="alert" className="max-w-56 text-right text-destructive phone:text-left">
          {result.error}
        </span>
      ) : null}
    </span>
  );
}
