import { TriangleAlert } from "lucide-react";
import { dayOf, formatDay } from "@/lib/dates";
import type { ReviewLead } from "@/lib/review/standing";
import { ReviewButton } from "./buttons";

/** What research says against a lead: what's open, then what someone has checked. */
export function Concerns({ lead }: { lead: ReviewLead }) {
  if (!lead.concerns.length && !lead.duplicate) return null;
  return (
    <ul aria-label={`Concerns: ${lead.facts.businessName}`} className="grid gap-2">
      {lead.duplicate ? (
        <li className="rounded-md border border-warning/40 px-3 py-2 text-warning-foreground">
          This duplicates another lead, so it can&apos;t be qualified or sent. Open it to see which.
        </li>
      ) : null}
      {lead.concerns.map((concern) =>
        concern.reviewedAt ? (
          <li key={`${concern.kind} ${concern.signature}`} className="text-xs wrap-anywhere text-muted-foreground">
            {concern.detail}. Checked {formatDay(dayOf(new Date(concern.reviewedAt)))} by{" "}
            {concern.reviewedBy}: {concern.note}
          </li>
        ) : (
          <li
            key={`${concern.kind} ${concern.signature}`}
            className="flex items-start gap-2 rounded-md border border-warning/40 px-3 py-2 phone:flex-col"
          >
            <span className="flex min-w-0 flex-1 items-start gap-2 wrap-anywhere">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-foreground" />
              {concern.detail}
            </span>
            <ReviewButton
              leadId={lead.leadId}
              kind={concern.kind}
              signature={concern.signature}
              detail={concern.detail}
            />
          </li>
        ),
      )}
    </ul>
  );
}
