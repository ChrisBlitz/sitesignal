import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { StatusMark } from "@/components/status-mark";
import { dayOf, formatDay } from "@/lib/dates";
import type { BusinessContacts } from "@/lib/contacts/load";
import type { PermitIdentity } from "@/lib/identity/load";
import { EVIDENCE_KINDS, ROLES, SUPPORT, type EvidenceKind, type Role } from "@/lib/identity/support";
import { IDENTITY_STATUSES, type IdentityStatus } from "@/lib/ui/statuses";
import { ContactsSection } from "./contacts-section";
import { AddBusiness, AddSuggestion, CandidateButtons, DescribeBusiness } from "./identity-buttons";
import { UseNameButton } from "./use-name";

const link = "inline-flex items-center gap-1.5 text-primary underline underline-offset-2 phone:min-h-11";

const EVENTS: Record<string, string> = {
  business_added: "Business recorded",
  candidate_added: "Added to this permit",
  evidence_added: "Evidence added",
  proposed: "Set back to proposed",
  needs_research: "Marked as needing research",
  confirmed: "Confirmed",
  rejected: "Rejected",
  address_changed: "Address corrected, so it needs checking again",
};

/** Which business is at this address, and why we think so. For admins; no customer sees it. */
export function IdentityPanel({
  permit,
  identity,
  contacts,
  queue,
}: {
  permit: { id: string; address: string; city: string };
  identity: PermitIdentity;
  /** By business group. */
  contacts: Map<string, BusinessContacts>;
  queue: { rootId: string; name: string; place: { permit: { id: string } } }[];
}) {
  const today = dayOf(new Date());
  const { candidates, suggestions, businesses, events, hasUnit } = identity;
  const isConfirmed = (c: PermitIdentity["candidates"][number]) =>
    c.status === "confirmed" && (c.role === "occupant" || c.role === "owner");
  // Shown once per business, and still shown if a confirmation was withdrawn, so details can be erased.
  const showsContacts = (c: PermitIdentity["candidates"][number]) =>
    candidates.find((o) => o.group.rootId === c.group.rootId && isConfirmed(o))?.id === c.id ||
    (!candidates.some((o) => o.group.rootId === c.group.rootId && isConfirmed(o)) &&
      contacts.get(c.group.rootId)!.contacts.length > 0);
  const nextAfter = (rootId: string) => {
    const found = queue.find((q) => q.rootId !== rootId && q.place.permit.id !== permit.id);
    return found ? { permitId: found.place.permit.id, name: found.name } : null;
  };
  return (
    <section aria-labelledby="identity" className="grid gap-3">
      <div>
        <h2 id="identity" className="text-section font-semibold">
          Business identity
        </h2>
        <p className="text-xs text-muted-foreground">
          Who occupies the address. Confirming it doesn&apos;t qualify the lead.
        </p>
      </div>

      {candidates.length ? (
        <ul aria-label="Businesses for this permit" className="divide-y rounded-lg border">
          {candidates.map((candidate) => (
            <li key={candidate.id} className="grid gap-2 p-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <h3 className="font-medium wrap-break-word">{candidate.business.name}</h3>
                <StatusMark status={IDENTITY_STATUSES[candidate.status as IdentityStatus]} />
                <span className="text-muted-foreground">{ROLES[candidate.role as Role]}</span>
                <span className="text-muted-foreground">{SUPPORT[candidate.support]}</span>
              </div>
              {candidate.mergedInto ? <p className="text-xs">Recorded as the same business as {candidate.mergedInto.name}.</p> : null}
              {candidate.business.legal_name || candidate.business.other_names.length || candidate.business.website ? (
                <p className="text-xs wrap-break-word text-muted-foreground">
                  {[candidate.business.legal_name, ...candidate.business.other_names, candidate.business.website]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              ) : null}
              {candidate.note ? <p className="text-xs wrap-break-word">Note: {candidate.note}</p> : null}
              {candidate.evidence.length ? (
                <ul aria-label={`Evidence for ${candidate.business.name}`} className="grid gap-1 text-xs">
                  {candidate.evidence.map((e) => (
                    <li key={e.id} className="wrap-break-word">
                      <span className="font-medium">{EVIDENCE_KINDS[e.kind as EvidenceKind]}</span>, seen {formatDay(e.observed_on)}: {e.statement}
                      {e.names_address ? ` (names the address${e.names_unit ? " and unit" : ""})` : ""}
                      {e.stale ? " Checked against an earlier address." : ""}{" "}
                      {e.source_url ? (
                        <a href={e.source_url} target="_blank" rel="noopener noreferrer" className={link}>
                          Source
                          <ExternalLink aria-hidden="true" className="size-3" />
                          <span className="sr-only">(opens in a new tab)</span>
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">No evidence recorded yet.</p>
              )}
              {candidate.lead ? (
                <p className="text-warning-foreground">
                  There is already a lead for this business at this location.{" "}
                  <Link href={`/admin/research/${candidate.lead.permitId}`} className={link}>
                    Open that lead
                  </Link>
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {candidate.lead || candidate.status === "rejected" ? null : <UseNameButton name={candidate.business.name} />}
                <CandidateButtons
                  candidate={{ id: candidate.id, version: candidate.updated_at, role: candidate.role as Role, status: candidate.status }}
                  name={candidate.business.name}
                  today={today}
                  hasUnit={hasUnit}
                />
                <DescribeBusiness business={candidate.business} />
              </div>
              {showsContacts(candidate) ? (
                <ContactsSection
                  permit={permit}
                  business={candidate.business}
                  confirmed={isConfirmed(candidate)}
                  data={contacts.get(candidate.group.rootId)!}
                  today={today}
                  next={nextAfter(candidate.group.rootId)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">No business recorded for this permit yet.</p>
      )}

      {suggestions.length ? (
        <div>
          <h3 className="mb-1 text-xs text-muted-foreground">Possible names, not checked</h3>
          <ul aria-label="Suggestions" className="divide-y rounded-lg border">
            {suggestions.map((s) => (
              <li key={s.name} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <div className="min-w-0">
                  <p className="wrap-break-word">{s.name}</p>
                  <p className="text-xs text-muted-foreground">{s.why}</p>
                </div>
                <AddSuggestion permitId={permit.id} name={s.name} role={s.role} businessId={s.businessId} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <AddBusiness permitId={permit.id} businesses={businesses} />
        <a
          href={`https://duckduckgo.com/?q=${encodeURIComponent(`"${permit.address}" ${permit.city} VA`)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={link}
        >
          Search the web for this address
          <ExternalLink aria-hidden="true" className="size-3.5" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </div>

      {events.length ? (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground phone:min-h-11">Identity history</summary>
          <ul className="mt-2 grid gap-1 text-xs">
            {events.map((event) => (
              <li key={event.id} className="wrap-break-word">
                {formatDay(dayOf(new Date(event.at)))}: {EVENTS[event.kind] ?? event.kind}
                {event.business ? ` (${event.business})` : ""}
                {event.note ? `: ${event.note}` : ""} by {event.actor_email || "Unknown account"}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
