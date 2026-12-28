import Link from "next/link";
import type { getConflicts } from "@/lib/leads/queries";
import type { PermitStatus } from "@/lib/ui/statuses";

/**
 * Shown when a permit correction has brought two leads for one business to the
 * same location. The correction stands; qualification is what is held back.
 */
export function ConflictWarning({
  conflicts,
  status,
}: {
  conflicts: Awaited<ReturnType<typeof getConflicts>>;
  /** What this permit shows as. */
  status: PermitStatus;
}) {
  if (!conflicts.length) return null;
  return (
    <div className="rounded-md border border-warning/40 px-3 py-2 text-warning-foreground">
      <p className="font-semibold">Possible duplicate lead</p>
      <ul>
        {conflicts.map((other) => (
          <li key={other.lead_id}>
            {other.business_name} at {other.address}, {other.city} has its own lead.{" "}
            <Link href={`/admin/research/${other.permit_id}`} className="underline underline-offset-2">
              Open the other lead
            </Link>
          </li>
        ))}
      </ul>
      <p>
        {status === "qualified"
          ? "This lead is already qualified. The other one can't be qualified while this stands."
          : status === "incorrect"
            ? "This lead is marked incorrect but still holds this location, so the other one can't be qualified."
            : conflicts[0].blocks
              ? "This lead can't be qualified while both stand."
              : "This is the older lead, so the other one can't be qualified."}
      </p>
    </div>
  );
}
