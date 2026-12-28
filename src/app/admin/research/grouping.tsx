"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { DecisionDialog } from "@/components/decision-dialog";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { PERMIT_STATUSES, type PermitStatus } from "@/lib/ui/statuses";
import { LEAVE_MESSAGE } from "@/lib/ui/unsaved";
import { changeGroup } from "./actions";

export interface Grouping {
  /** The permit whose workspace this is. */
  permitId: string;
  /** Null until the first draft is saved. */
  lead: {
    id: string;
    version: string;
    mainPermitId: string;
    permits: { id: string; number: string; address: string }[];
  } | null;
  /** Leads that may be the same business. */
  similar: {
    leadId: string;
    name: string;
    address: string;
    permitId: string;
    version: string;
    status: PermitStatus;
    sameLocation: boolean;
  }[];
  /** Permits without a lead on the same street. */
  nearby: { id: string; number: string; address: string }[];
}

type Change = { action: "attach" | "detach" | "main"; leadId: string; version: string; permitId: string };

const row = "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2";

/** A lead that has left research: adding to it needs a confirmation. */
const decided = (status: PermitStatus) => status !== "new" && status !== "in_research";

export function PermitGrouping({ group, dirty }: { group: Grouping; dirty: boolean }) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { lead, similar, nearby, permitId } = group;
  const grouped = (lead?.permits.length ?? 0) > 1;

  if (!grouped && !similar.length && !nearby.length) return null;

  // Changing the group reloads the form, so unsaved edits would be lost.
  const change = (request: Change, viewPermitId = permitId) => {
    if (dirty && !window.confirm(LEAVE_MESSAGE)) return;
    setMessage(null);
    startTransition(async () => {
      const result = await changeGroup({ ...request, viewPermitId });
      if (result) setMessage(result.error);
    });
  };

  return (
    <div className="grid gap-4">
      {message ? (
        <p role="alert" className="rounded-md border border-error/30 bg-error-surface px-3 py-2 text-destructive">
          {message}
        </p>
      ) : null}

      {lead && grouped ? (
        <section aria-labelledby="grouped">
          <h2 id="grouped" className="text-section font-semibold">
            Permits for this lead
          </h2>
          <p className="mb-2 text-xs text-muted-foreground">
            The main permit supplies the number, address, project type and issue date. Choosing one
            at a different address clears the address confirmation and verified contacts.
          </p>
          <ul className="divide-y rounded-lg border">
            {lead.permits.map((permit) => {
              const main = permit.id === lead.mainPermitId;
              const target = { leadId: lead.id, version: lead.version, permitId: permit.id };
              return (
                <li key={permit.id} className={row}>
                  <span className="min-w-0">
                    <span className="font-mono wrap-break-word">{permit.number}</span>
                    <span className="block text-xs text-muted-foreground">{permit.address}</span>
                  </span>
                  {main ? (
                    <span className="text-xs font-medium">Main permit</span>
                  ) : (
                    <span className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={pending}
                        aria-label={`Make ${permit.number} the main permit`}
                        onClick={() => change({ action: "main", ...target })}
                      >
                        Make main
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={pending}
                        aria-label={`Remove ${permit.number} from this lead`}
                        onClick={() =>
                          // Once removed, this workspace would no longer show the lead.
                          change(
                            { action: "detach", ...target },
                            permit.id === permitId ? lead.mainPermitId : permitId,
                          )
                        }
                      >
                        Remove
                      </Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {similar.length ? (
        <section aria-labelledby="similar">
          <h2 id="similar" className="mb-2 text-section font-semibold">
            Possibly the same business
          </h2>
          <ul className="divide-y rounded-lg border">
            {similar.map((other) => (
              <li key={other.leadId} className={row}>
                <span className="min-w-0">
                  <Link
                    href={`/admin/research/${other.permitId}`}
                    className="font-medium underline underline-offset-2"
                  >
                    {other.name || "Unnamed lead"}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{other.address}</span>
                  <StatusMark className="text-xs" status={PERMIT_STATUSES[other.status]} />
                  {!lead && decided(other.status) && !other.sameLocation ? (
                    <span className="block text-xs text-muted-foreground">
                      A different location, so this permit needs its own lead.
                    </span>
                  ) : null}
                </span>
                {lead || (decided(other.status) && !other.sameLocation) ? null : decided(
                    other.status,
                  ) ? (
                  <DecisionDialog
                    trigger={
                      <Button type="button" variant="outline" disabled={pending || dirty}>
                        Add this permit to it
                      </Button>
                    }
                    title={`Add to a lead that is ${PERMIT_STATUSES[other.status].label}?`}
                    description={`${other.name || "This lead"} is ${PERMIT_STATUSES[other.status].label}. This permit takes that status, leaves the research queue, and the addition is recorded.`}
                    confirmLabel="Add permit"
                    action={async () =>
                      changeGroup({
                        action: "attach",
                        leadId: other.leadId,
                        version: other.version,
                        permitId,
                        viewPermitId: permitId,
                        confirmedStatus: other.status,
                      })
                    }
                  />
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() =>
                      change({
                        action: "attach",
                        leadId: other.leadId,
                        version: other.version,
                        permitId,
                      })
                    }
                  >
                    Add this permit to it
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {nearby.length ? (
        <section aria-labelledby="nearby">
          <h2 id="nearby" className="text-section font-semibold">
            Other permits on this street
          </h2>
          <p className="mb-2 text-xs text-muted-foreground">
            {lead
              ? "Add one only if it is the same business."
              : "Save a draft first to add any of these to this lead."}
          </p>
          <ul className="divide-y rounded-lg border">
            {nearby.map((permit) => (
              <li key={permit.id} className={row}>
                <span className="min-w-0">
                  <span className="font-mono wrap-break-word">{permit.number}</span>
                  <span className="block text-xs text-muted-foreground">{permit.address}</span>
                </span>
                {lead ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    aria-label={`Add ${permit.number} to this lead`}
                    onClick={() =>
                      change({
                        action: "attach",
                        leadId: lead.id,
                        version: lead.version,
                        permitId: permit.id,
                      })
                    }
                  >
                    Add
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
