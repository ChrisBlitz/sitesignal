"use client";

import { DecisionDialog, type DecisionField } from "@/components/decision-dialog";
import { Button } from "@/components/ui/button";
import { CONTACT_KINDS, CONTACT_ROLES, FLAGS, RECHECK_DAYS, SOURCE_KINDS } from "@/lib/contacts/status";
import { addContact, addSource, eraseContact, flagContact, recordNothingFound } from "./contact-actions";
import { ActButton } from "./identity-buttons";

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

const sourceFields = (today: string): DecisionField[] => [
  { name: "sourceKind", label: "Where you saw it", type: "select", options: options(SOURCE_KINDS), defaultValue: "business_website" },
  { name: "sourceUrl", label: "Link", type: "text" },
  { name: "namesLocation", label: "The source names this location", type: "checkbox" },
  { name: "statesTitle", label: "For a person: the source gives their job title", type: "checkbox" },
  { name: "observedOn", label: "Date you saw it", type: "date", defaultValue: today },
];

export function AddContact({
  permitId,
  business,
  people,
  today,
}: {
  permitId: string;
  business: { id: string; name: string };
  people: { id: string; value: string }[];
  today: string;
}) {
  return (
    <DecisionDialog
      trigger={<Button type="button" variant="outline" aria-label={`Add contact for ${business.name}`}>Add contact</Button>}
      title={`Contact for ${business.name}`}
      description="Business details only. Recording it doesn't verify it."
      confirmLabel="Save contact"
      fields={[
        { name: "kind", label: "What it is", type: "select", options: options(CONTACT_KINDS), defaultValue: "phone" },
        { name: "value", label: "Number, address or person's name", type: "text" },
        { name: "role", label: "What they handle", type: "select", options: options(CONTACT_ROLES), defaultValue: "other" },
        { name: "jobTitle", label: "Job title, for a person", type: "text" },
        ...(people.length
          ? [
              {
                name: "personId",
                label: "Direct phone or email of",
                type: "select",
                options: [{ value: "", label: "No one in particular" }, ...people.map((p) => ({ value: p.id, label: p.value }))],
              } satisfies DecisionField,
            ]
          : []),
        { name: "locationOnly", label: "Only for this location", type: "checkbox" },
        ...sourceFields(today),
      ]}
      action={(values) => addContact(permitId, business.id, values)}
    />
  );
}

export function ContactButtons({
  permitId,
  contact,
  today,
  canAddSource,
}: {
  permitId: string;
  contact: { id: string; version: string; value: string; flag: string; kind: string };
  today: string;
  canAddSource: boolean;
}) {
  return (
    <>
      {canAddSource ? (
        <DecisionDialog
          trigger={<Button type="button" variant="outline" aria-label={`Add source for ${contact.value}`}>Add source</Button>}
          title={`Another source for ${contact.value}`}
          description="It can't be edited afterwards."
          confirmLabel="Save source"
          fields={sourceFields(today)}
          action={(values) => addSource(permitId, contact.id, values)}
        />
      ) : null}
      <DecisionDialog
        trigger={<Button type="button" variant="outline" aria-label={`Flag ${contact.value}`}>Flag</Button>}
        title={`Flag ${contact.value}`}
        description="A flag stays until you change it. New sources don't clear it."
        confirmLabel="Save"
        fields={[
          { name: "flag", label: "Mark as", type: "select", options: options(FLAGS), defaultValue: contact.flag === "none" ? "needs_review" : "none" },
          { name: "reason", label: "Why", type: "textarea" },
        ]}
        action={(values) => flagContact(contact.id, contact.version, values)}
      />
      <DecisionDialog
        trigger={<Button type="button" variant="outline" aria-label={`Erase ${contact.value}`}>Erase</Button>}
        title={`Erase ${contact.value}?`}
        description={
          contact.kind === "person"
            ? "Removes their name, title, direct phone and email, and the sources. It can't be undone. They are also removed from leads not yet sent; a lead left with no verified contact returns to research. Sent reports and lead history keep them."
            : "Removes this detail and its sources. It can't be undone. It is also removed from leads not yet sent; a lead left with no verified contact returns to research. Sent reports and lead history keep it, and it won't be sent again."
        }
        confirmLabel="Erase"
        action={() => eraseContact(contact.id, contact.version)}
      />
    </>
  );
}

export function NothingFound({ business }: { business: { id: string; name: string } }) {
  return (
    <ActButton
      label={`Nothing found, look again in ${RECHECK_DAYS} days`}
      name={`Nothing found, look again in ${RECHECK_DAYS} days: ${business.name}`}
      action={() => recordNothingFound(business.id)}
    />
  );
}
