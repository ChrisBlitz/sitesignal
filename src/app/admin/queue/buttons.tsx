"use client";

import { useState, useTransition } from "react";
import { DecisionDialog } from "@/components/decision-dialog";
import { Button } from "@/components/ui/button";
import type { BusinessType } from "@/lib/domain";
import { approveLead, assignCompanies, reviewConcern, type QueueResult } from "./actions";

function ActionButton({
  label,
  name,
  run,
}: {
  label: string;
  /** For screen readers, which hear many of these on one page. */
  name: string;
  run: () => Promise<QueueResult>;
}) {
  const [problem, setProblem] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        // Not disabled while saving: that would drop the keyboard focus.
        aria-disabled={pending || undefined}
        aria-label={name}
        onClick={() => {
          if (pending) return;
          setProblem("");
          startTransition(async () => setProblem((await run())?.error ?? ""));
        }}
      >
        {pending ? "Saving…" : label}
      </Button>
      {problem ? (
        <span role="alert" className="text-destructive">
          {problem}
        </span>
      ) : null}
    </span>
  );
}

export function ApproveButton(props: {
  leadId: string;
  seen: string;
  checked: string;
  business: string;
}) {
  const { business, ...target } = props;
  return (
    <ActionButton
      label="Approve as qualified"
      name={`Approve as qualified: ${business}`}
      run={() => approveLead(target)}
    />
  );
}

export function AssignButton({
  business,
  companies,
  ...lead
}: {
  leadId: string;
  seen: string;
  businessType: BusinessType;
  business: string;
  companies: { id: string; name: string }[];
}) {
  const label = companies.length === 1 ? "Assign suggested" : `Assign all ${companies.length}`;
  return (
    <ActionButton
      label={label}
      name={`${label}: ${business} to ${companies.map((c) => c.name).join(", ")}`}
      run={() => assignCompanies({ ...lead, companyIds: companies.map((c) => c.id) })}
    />
  );
}

export function ReviewButton({
  leadId,
  kind,
  signature,
  detail,
}: {
  leadId: string;
  kind: string;
  signature: string;
  detail: string;
}) {
  return (
    <DecisionDialog
      trigger={
        <Button variant="outline" aria-label={`Mark checked: ${detail}`}>
          Mark checked
        </Button>
      }
      title="Mark this as checked?"
      description={`${detail}. Your note is kept with your name. It comes back if the facts change.`}
      confirmLabel="Mark checked"
      fields={[{ name: "note", label: "What did you check?", type: "textarea" }]}
      action={({ note }) => reviewConcern({ leadId, kind, signature, note })}
    />
  );
}
