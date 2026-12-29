import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { StatusMark } from "@/components/status-mark";
import type { BusinessContacts, ContactRow } from "@/lib/contacts/load";
import { CONTACT_KINDS, CONTACT_ROLES, isFreeMail, SOURCE_KINDS, type ContactRole, type SourceKind } from "@/lib/contacts/status";
import { formatDay } from "@/lib/dates";
import { CONTACT_STATUSES } from "@/lib/ui/statuses";
import { AddContact, ContactButtons, NothingFound } from "./contact-buttons";
import { UseContactButton } from "./use-name";

const link = "inline-flex items-center gap-1.5 text-primary underline underline-offset-2 phone:min-h-11";
const USABLE = ["discovered", "supported", "needs_review", "verified"];

function Away({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={link}>
      {label}
      <ExternalLink aria-hidden="true" className="size-3" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

function Contact({
  contact,
  others,
  permitId,
  today,
  confirmed,
}: {
  contact: ContactRow;
  others: boolean;
  permitId: string;
  today: string;
  confirmed: boolean;
}) {
  const usable = USABLE.includes(contact.status);
  const { kind } = contact;
  return (
    <li className="grid gap-1.5 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="font-medium wrap-anywhere">{contact.value}</p>
        <StatusMark status={CONTACT_STATUSES[contact.status]} />
      </div>
      <p className="text-xs wrap-break-word text-muted-foreground">
        {[
          contact.person ? `Direct ${CONTACT_KINDS[kind].toLowerCase()} of ${contact.person}` : CONTACT_KINDS[kind],
          contact.job_title,
          CONTACT_ROLES[contact.role as ContactRole],
          contact.permit_id ? "This location only" : "",
          kind === "email" && isFreeMail(contact.value) ? "Free mail address: check the business publishes it" : "",
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {contact.why ? <p className="text-xs">{contact.why}</p> : null}
      {contact.flag_reason ? <p className="text-xs wrap-break-word">Note: {contact.flag_reason}</p> : null}
      {others ? <p className="text-xs">Another {CONTACT_KINDS[kind].toLowerCase()} is also recorded.</p> : null}
      {contact.otherName ? (
        <p className="text-xs text-warning-foreground">
          Also on the lead for {contact.otherName.name}.{" "}
          <Link href={`/admin/research/${contact.otherName.permitId}`} className={link}>
            Check it isn&apos;t the same business
          </Link>
        </p>
      ) : null}
      {!usable && contact.onLeads.length ? (
        <p className="text-xs text-warning-foreground">
          A lead still holds this.{" "}
          <Link href={`/admin/research/${contact.onLeads[0].permitId}`} className={link}>
            Open that lead
          </Link>
        </p>
      ) : null}
      <ul aria-label={`Sources for ${contact.value}`} className="grid gap-1 text-xs">
        {contact.sources.map((source) => (
          <li key={source.id} className="wrap-break-word">
            {SOURCE_KINDS[source.kind as SourceKind]}, seen {formatDay(source.observed_on)}
            {source.names_location ? ", names this location" : ""}
            {source.states_title ? ", gives the job title" : ""}{" "}
            {source.source_url ? <Away href={source.source_url} label="Source" /> : null}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-start gap-2">
        {usable && kind !== "person" ? (
          <UseContactButton type={kind} value={contact.value} sourceUrl={contact.sources[0]?.source_url ?? ""} />
        ) : null}
        <ContactButtons
          permitId={permitId}
          contact={{ id: contact.id, version: contact.updated_at, value: contact.value, flag: contact.flag, kind }}
          today={today}
          canAddSource={confirmed}
        />
      </div>
    </li>
  );
}

/** Who to contact at one business, and where each detail was seen. For admins. */
export function ContactsSection({
  permit,
  business,
  confirmed,
  data,
  today,
  next,
}: {
  permit: { id: string; city: string };
  business: { id: string; name: string; website: string };
  /** Contacts are added only while the business is confirmed here. */
  confirmed: boolean;
  data: BusinessContacts;
  today: string;
  /** Another permit in the contact queue, if any. */
  next: { permitId: string; name: string } | null;
}) {
  const { contacts, research } = data;
  const id = `contacts-${business.id}`;
  return (
    <section aria-labelledby={id} id="contacts" className="grid gap-2 border-t pt-3">
      <h4 id={id} className="font-medium">
        Contacts<span className="sr-only"> for {business.name}</span>
      </h4>
      {research?.status === "nothing_found" ? (
        <p className="text-xs">
          Searched {formatDay(research.last_searched_on!)}, nothing found.
          {research.recheck_on ? ` Look again on ${formatDay(research.recheck_on)}.` : ""}
        </p>
      ) : null}
      {contacts.length ? (
        <ul aria-label={`Contacts for ${business.name}`} className="divide-y">
          {contacts.map((contact) => (
            <Contact
              key={contact.id}
              contact={contact}
              others={contacts.some(
                (c) => c.id !== contact.id && c.kind === contact.kind && c.kind !== "person" && USABLE.includes(c.status),
              )}
              permitId={permit.id}
              today={today}
              confirmed={confirmed}
            />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">No contact recorded yet.</p>
      )}
      {confirmed ? (
        <>
          <div className="flex flex-wrap items-start gap-2">
            <AddContact
              permitId={permit.id}
              business={business}
              people={contacts.filter((c) => c.kind === "person" && USABLE.includes(c.status))}
              today={today}
            />
            {contacts.some((c) => USABLE.includes(c.status)) ? null : <NothingFound business={business} />}
          </div>
          <div className="flex flex-wrap gap-x-4 text-xs">
            {business.website ? <Away href={business.website} label="Business website" /> : null}
            <Away
              href={`https://duckduckgo.com/?q=${encodeURIComponent(`"${business.name}" ${permit.city} VA contact`)}`}
              label="Search the web"
            />
            <Away href="https://npiregistry.cms.hhs.gov/search" label="Provider registry (medical, dental)" />
          </div>
        </>
      ) : null}
      {next ? (
        <p className="text-xs">
          <Link href={`/admin/research/${next.permitId}#contacts`} className={link}>
            Next business to research: {next.name}
          </Link>
        </p>
      ) : null}
    </section>
  );
}
