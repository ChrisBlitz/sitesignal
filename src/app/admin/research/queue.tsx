import Link from "next/link";
import { cn } from "cn";
import { StatusMark } from "@/components/status-mark";
import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";
import type { listQueue } from "@/lib/leads/queries";
import { EXCLUSIONS, PERMIT_CLASSES } from "@/lib/permits/classify";
import { nextStep } from "@/lib/permits/opportunity";
import { IDENTITY_STATUSES, RESEARCH_STATUSES, type ResearchStatus } from "@/lib/ui/statuses";

type QueueRow = Awaited<ReturnType<typeof listQueue>>["rows"][number];

/** The permits still to research, each named by its business once known. */
export function ResearchQueue({ rows, current }: { rows: QueueRow[]; current?: string }) {
  return (
    <ul className="divide-y rounded-lg border">
      {rows.map((permit) => (
        <li key={permit.id}>
          <Link
            href={`/admin/research/${permit.id}`}
            aria-current={permit.id === current ? "page" : undefined}
            className={cn(
              "grid min-h-11 gap-0.5 px-3 py-2 hover:bg-surface",
              permit.id === current && "bg-tint hover:bg-tint",
            )}
          >
            <span className="font-medium wrap-break-word">
              {permit.businessName || permit.address}
            </span>
            <span className="font-mono text-xs wrap-break-word text-muted-on-tint">
              {permit.permit_number}
            </span>
            <span className="text-xs text-muted-on-tint">
              {PROJECT_TYPES[permit.project_type as ProjectType]}, {permit.city}
            </span>
            <span className="text-xs">
              {permit.opportunity.exclusion
                ? `Excluded: ${EXCLUSIONS[permit.opportunity.exclusion]}`
                : `${PERMIT_CLASSES[permit.opportunity.class]}, score ${permit.opportunity.score}`}
            </span>
            {permit.opportunity.exclusion ? null : (
              <span className="text-xs wrap-break-word">Next: {nextStep(permit)}</span>
            )}
            {permit.identity ? (
              <span className="text-xs">
                Business: {IDENTITY_STATUSES[permit.identity].label.toLowerCase()}
              </span>
            ) : null}
            <StatusMark
              className="text-xs"
              status={RESEARCH_STATUSES[permit.research_status as ResearchStatus]}
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
