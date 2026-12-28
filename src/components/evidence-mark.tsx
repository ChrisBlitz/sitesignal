import { cn } from "cn";
import { Check, CircleDashed, Stamp } from "lucide-react";

/** Says where a fact came from. Solid means verified, dashed means estimated or missing. */
export type Evidence =
  | { kind: "verified"; on: string; label?: "Verified" | "Reviewed" }
  | { kind: "permit" }
  | { kind: "estimate" }
  | { kind: "not_found"; searchedOn?: string };

export function EvidenceMark({ evidence }: { evidence: Evidence }) {
  const base = "inline-flex items-center gap-1.5 text-xs whitespace-nowrap";
  const icon = "size-3.5";

  switch (evidence.kind) {
    case "verified":
      return (
        <span className={cn(base, "text-primary")}>
          <Check aria-hidden="true" className={icon} />
          {evidence.label ?? "Verified"} {evidence.on}
        </span>
      );
    case "permit":
      return (
        <span className={cn(base, "text-foreground")}>
          <Stamp aria-hidden="true" className={icon} />
          Permit record
        </span>
      );
    case "estimate":
      return (
        <span className={cn(base, "text-warning-text")}>
          <CircleDashed aria-hidden="true" className={icon} />
          Estimate
        </span>
      );
    case "not_found":
      return evidence.searchedOn ? (
        <span className={cn(base, "text-muted-foreground")}>Searched {evidence.searchedOn}</span>
      ) : null;
  }
}

/** One labelled fact with its source. Estimates and gaps never look like facts. */
export function FactRow({
  label,
  value,
  evidence,
}: {
  label: string;
  value?: string;
  evidence: Evidence;
}) {
  return (
    <div className="grid grid-cols-[11rem_1fr_auto] items-baseline gap-x-4 border-b py-2.5 phone:grid-cols-[1fr_auto]">
      <dt className="text-muted-foreground phone:col-span-2">{label}</dt>
      <dd className="min-w-0 break-words">
        {evidence.kind === "not_found" || !value ? (
          <span className="text-muted-foreground">Not found</span>
        ) : (
          <span
            className={cn(
              evidence.kind === "estimate" &&
                "border-b border-dashed border-muted-foreground pb-px",
            )}
          >
            {value}
          </span>
        )}
      </dd>
      <dd>
        <EvidenceMark evidence={evidence} />
      </dd>
    </div>
  );
}
