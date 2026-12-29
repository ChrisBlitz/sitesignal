"use client";

import { DecisionDialog, type DecisionField } from "@/components/decision-dialog";
import { Button } from "@/components/ui/button";
import {
  ATTEMPTS,
  DIMENSIONS,
  METHODS,
  OUTCOMES,
  ROLES_ANSWERING,
  VALUE_TAGS,
  type Dimension,
} from "@/lib/verification/status";
import { assessValue, queuePermits, recordAttempt, recordCheck } from "./actions";

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

const SEEN: Partial<Record<Dimension, DecisionField>> = {
  business: { name: "nameSeen", label: "Business name given", type: "text", hint: "Trade name, as they say it." },
  address: { name: "addressSeen", label: "Street address given", type: "text" },
  suite: { name: "suiteSeen", label: "Suite or unit given", type: "text" },
  contact: {
    name: "contactType",
    label: "Kind of contact",
    type: "select",
    options: [
      { value: "", label: "Choose" },
      { value: "phone", label: "Phone" },
      { value: "email", label: "Email" },
    ],
  },
};

export function RecordButton({ permitId, dimension, today }: { permitId: string; dimension: Dimension; today: string }) {
  const seen = SEEN[dimension];
  const label = DIMENSIONS[dimension].toLowerCase();
  return (
    <DecisionDialog
      trigger={
        <Button variant="outline" size="sm" className="phone:min-h-11">
          Record<span className="sr-only"> {label}</span>
        </Button>
      }
      title={`Record: ${label}`}
      description="Only a real person's answer confirms something: a conversation, a genuine reply or a visit. A voicemail, automated reply, website or listing does not. Recording here doesn't verify a lead's contact or qualify it."
      confirmLabel="Save record"
      fields={[
        {
          name: "outcome",
          label: "Result",
          type: "select",
          options: [{ value: "", label: "Choose" }, ...options(OUTCOMES)],
        },
        { name: "method", label: "How you checked", type: "select", options: [{ value: "", label: "Choose" }, ...options(METHODS)] },
        {
          name: "spokeWith",
          label: "Role of the person who answered",
          type: "select",
          options: [{ value: "", label: "Nobody answered" }, ...options(ROLES_ANSWERING)],
        },
        ...(seen ? [seen] : []),
        { name: "sourceUrl", label: "Link to the source", type: "text" },
        {
          name: "note",
          label: "What was learned, and what is still uncertain",
          type: "textarea",
          hint: "About the business only. No names of people, phone numbers, email addresses, or anything personal. Not every name is caught, and this can't be edited or erased.",
        },
        { name: "observedOn", label: "Date of the check", type: "date", defaultValue: today },
      ]}
      action={(values) => recordCheck(permitId, { ...values, dimension })}
    />
  );
}

export function AttemptButton({ permitId, today }: { permitId: string; today: string }) {
  return (
    <DecisionDialog
      trigger={<Button variant="outline">Record no answer</Button>}
      title="Tried, but got no answer"
      description="Keeps a note that you tried. It confirms and rejects nothing."
      confirmLabel="Save attempt"
      fields={[
        { name: "method", label: "What happened", type: "select", options: [{ value: "", label: "Choose" }, ...options(ATTEMPTS)] },
        { name: "note", label: "Note (optional)", type: "textarea", hint: "No names of people, phone numbers or email addresses." },
        { name: "observedOn", label: "Date you tried", type: "date", defaultValue: today },
      ]}
      action={(values) => recordAttempt(permitId, values)}
    />
  );
}

export function AssessButton({ permitId }: { permitId: string }) {
  return (
    <DecisionDialog
      trigger={<Button variant="outline">Assess value</Button>}
      title="Is this worth anything to a cleaning company?"
      description="A judgement, kept apart from qualification. Choose all that apply."
      confirmLabel="Save assessment"
      fields={[
        ...Object.entries(VALUE_TAGS).map(([tag, label]): DecisionField => ({ name: `tag_${tag}`, label, type: "checkbox" })),
        {
          name: "rationale",
          label: "What this rests on",
          type: "textarea",
          hint: "About the business only. No names of people, phone numbers or email addresses. This can't be edited or erased.",
        },
        {
          name: "source",
          label: "Who judged it",
          type: "select",
          options: [
            { value: "researcher", label: "My own research" },
            { value: "customer_feedback", label: "Feedback from a real cleaning company" },
          ],
        },
      ]}
      action={(values) => assessValue(permitId, values)}
    />
  );
}

export function QueueButton() {
  return (
    <DecisionDialog
      trigger={<Button variant="outline">Add permits</Button>}
      title="Add permits to verify"
      description="Enter county permit numbers that are already imported."
      confirmLabel="Add"
      fields={[{ name: "numbers", label: "Permit numbers", type: "textarea", hint: "One per line, or separated by commas." }]}
      action={queuePermits}
    />
  );
}
