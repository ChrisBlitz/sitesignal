"use client";

import { useState, useTransition } from "react";
import { DecisionDialog, type DecisionField } from "@/components/decision-dialog";
import { Button } from "@/components/ui/button";
import { EVIDENCE_KINDS, ROLES, type Role } from "@/lib/identity/support";
import {
  addCandidate,
  addEvidence,
  decideCandidate,
  describeBusiness,
  markDifferent,
  mergeBusinesses,
  unmergeBusiness,
} from "./identity-actions";

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

const roleField = (defaultValue: Role): DecisionField => ({
  name: "role",
  label: "Who they are here",
  type: "select",
  options: options(ROLES),
  defaultValue,
});

/** A button that acts at once, showing why if it couldn't. */
export function ActButton({
  label,
  name,
  action,
}: {
  label: string;
  name: string;
  action: () => Promise<{ error: string } | undefined>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <span className="grid justify-items-start gap-1">
      <Button
        type="button"
        variant="outline"
        aria-label={name}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError((await action())?.error ?? null);
          })
        }
      >
        {label}
      </Button>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  );
}

export function AddSuggestion({
  permitId,
  name,
  role,
  businessId,
}: {
  permitId: string;
  name: string;
  role: Role;
  businessId: string | null;
}) {
  return (
    <ActButton
      label="Add"
      name={`Add ${name}`}
      action={() => addCandidate(permitId, { businessId: businessId ?? "", name, role })}
    />
  );
}

export function AddBusiness({
  permitId,
  businesses,
}: {
  permitId: string;
  businesses: { id: string; name: string }[];
}) {
  return (
    <DecisionDialog
      trigger={<Button type="button" variant="outline">Add a business</Button>}
      title="Add a business to this permit"
      description="It is listed as proposed until you decide."
      confirmLabel="Add"
      fields={[
        {
          name: "businessId",
          label: "Already recorded",
          type: "select",
          options: [{ value: "", label: "No, it's new" }, ...businesses.map((b) => ({ value: b.id, label: b.name }))],
        },
        { name: "name", label: "Business name, if new", type: "text" },
        { name: "website", label: "Website, if new (optional)", type: "text" },
        roleField("unknown"),
      ]}
      action={(values) => addCandidate(permitId, values)}
    />
  );
}

export function CandidateButtons({
  candidate,
  name,
  today,
  hasUnit,
}: {
  candidate: { id: string; version: string; role: Role; status: string };
  name: string;
  today: string;
  hasUnit: boolean;
}) {
  const note = (label: string): DecisionField => ({ name: "note", label, type: "textarea" });
  const decide = (status: string, role: Role) => (values: Record<string, string>) =>
    decideCandidate(candidate.id, candidate.version, { status, role, ...values });
  return (
    <>
      <DecisionDialog
        trigger={<Button type="button" variant="outline" aria-label={`Add evidence for ${name}`}>Add evidence</Button>}
        title={`Evidence for ${name}`}
        description="Record what you saw and where. It can't be edited afterwards."
        confirmLabel="Save evidence"
        fields={[
          { name: "kind", label: "Source", type: "select", options: options(EVIDENCE_KINDS), defaultValue: "business_website" },
          { name: "sourceUrl", label: "Link", type: "text" },
          { name: "statement", label: "What it shows", type: "textarea" },
          { name: "namesAddress", label: "It places the business at this street address", type: "checkbox" },
          ...(hasUnit
            ? [{ name: "namesUnit", label: "It names this suite or unit", type: "checkbox" } as const]
            : []),
          { name: "observedOn", label: "Date you saw it", type: "date", defaultValue: today },
        ]}
        action={(values) => addEvidence(candidate.id, values)}
      />
      {candidate.status === "confirmed" ? null : (
        <DecisionDialog
          trigger={<Button type="button" aria-label={`Confirm ${name}`}>Confirm</Button>}
          title={`Confirm ${name}?`}
          description="It records who they are at this address. It doesn't qualify the lead or verify a contact."
          confirmLabel="Confirm"
          fields={[roleField(candidate.role === "unknown" ? "occupant" : candidate.role), note("Note (optional)")]}
          action={(values) => decideCandidate(candidate.id, candidate.version, { status: "confirmed", ...values })}
        />
      )}
      {candidate.status === "needs_research" ? null : (
        <DecisionDialog
          trigger={<Button type="button" variant="outline" aria-label={`${name} needs research`}>Needs research</Button>}
          title={`${name} needs more research`}
          description="It stays in the identity review."
          confirmLabel="Save"
          fields={[note("What is still unknown (optional)")]}
          action={decide("needs_research", candidate.role)}
        />
      )}
      {candidate.status === "rejected" ? null : (
        <DecisionDialog
          trigger={<Button type="button" variant="outline" aria-label={`Reject ${name}`}>Reject</Button>}
          title={`Reject ${name}?`}
          description="It stays on record as not the business here."
          confirmLabel="Reject"
          fields={[note("Why")]}
          action={decide("rejected", candidate.role)}
        />
      )}
    </>
  );
}

export function DescribeBusiness({
  business,
}: {
  business: { id: string; updated_at: string; name: string; legal_name: string; other_names: string[]; website: string };
}) {
  return (
    <DecisionDialog
      trigger={<Button type="button" variant="outline" aria-label={`Details of ${business.name}`}>Details</Button>}
      title={business.name}
      description="These help spot the same business recorded twice. The old values are kept in the history."
      confirmLabel="Save details"
      fields={[
        { name: "legalName", label: "Legal name", type: "text", defaultValue: business.legal_name },
        { name: "otherNames", label: "Trade names, one per line", type: "textarea", defaultValue: business.other_names.join("\n") },
        { name: "website", label: "Website", type: "text", defaultValue: business.website },
      ]}
      action={(values) => describeBusiness(business.id, business.updated_at, values)}
    />
  );
}

export function PairButtons({
  first,
  second,
}: {
  first: { id: string; name: string };
  second: { id: string; name: string };
}) {
  const ids = { first: first.id, second: second.id };
  return (
    <div className="flex flex-wrap items-start gap-2">
      <DecisionDialog
        trigger={<Button type="button" variant="outline" aria-label={`${first.name} and ${second.name} are the same business`}>Same business</Button>}
        title="Record these as one business?"
        description="Their permits, locations and leads stay separate and unchanged. You can undo this."
        confirmLabel="Merge"
        fields={[
          {
            name: "keep",
            label: "Name to show",
            type: "select",
            options: [first, second].map((b) => ({ value: b.id, label: b.name })),
          },
        ]}
        action={(values) => mergeBusinesses(ids, values)}
      />
      <ActButton label="Different" name={`${first.name} and ${second.name} are different`} action={() => markDifferent(ids)} />
    </div>
  );
}

export function UndoMerge({ id, name }: { id: string; name: string }) {
  return <ActButton label="Undo merge" name={`Undo merge: ${name}`} action={() => unmergeBusiness(id)} />;
}
