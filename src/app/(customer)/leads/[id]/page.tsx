import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ExternalLink, Mail, Phone } from "lucide-react";
import { z } from "zod";
import { EvidenceMark, FactRow, type Evidence } from "@/components/evidence-mark";
import { PageHeader } from "@/components/page";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { getMyLead } from "@/lib/customer-leads/queries";
import { telHref, webLink } from "@/lib/customer-leads/sent-lead";
import { dayOf, formatDay } from "@/lib/dates";
import { BUSINESS_TYPES, PROJECT_TYPES, type BusinessType, type ProjectType } from "@/lib/domain";
import { requireCustomer } from "@/lib/permissions";
import { PERMIT_STATUSES } from "@/lib/ui/statuses";
import { DETAILS, DETAIL_KEYS, EVIDENCE_SOURCES, type EvidenceSource } from "@/lib/validation/lead";
import { Dispute } from "./dispute";
import { Tracking } from "./tracking";

export const metadata: Metadata = { title: "Lead" };

const day = (instant: string) => formatDay(dayOf(new Date(instant)));

const dated = (instant: string | null | undefined, label: "Verified" | "Reviewed"): Evidence =>
  instant ? { kind: "verified", on: day(instant), label } : { kind: "not_found" };

function Facts({
  title,
  note,
  intro,
  children,
}: {
  title: string;
  note?: string;
  /** A sentence above the facts. A definition list may only hold the facts themselves. */
  intro?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-section font-semibold">{title}</h2>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </div>
      {intro ? <p className="mt-1 mb-2 text-section wrap-anywhere">{intro}</p> : null}
      <dl className="mt-1">{children}</dl>
    </section>
  );
}

export default async function LeadPage({ params }: PageProps<"/leads/[id]">) {
  await requireCustomer();
  const { id } = await params;
  const found = z.uuid().safeParse(id).success ? await getMyLead(id) : null;
  if (!found) notFound();
  const { lead, incorrect, dispute } = found;
  // A lead found wrong, by us or through a dispute, offers no one to call.
  const wrong = incorrect || dispute?.outcome === "confirmed";

  const phone = lead.contacts.find((c) => c.type === "phone");
  const email = lead.contacts.find((c) => c.type === "email");
  const source = webLink(lead.sourceUrl);
  const extras = DETAIL_KEYS.filter((key) => lead.details[key]?.value);
  const contactEvidence = (contact: typeof phone): Evidence =>
    contact ? dated(contact.checkedAt, "Verified") : { kind: "not_found" };

  return (
    <div className="max-w-5xl">
      <Link
        href="/leads"
        className="mb-3 inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline phone:min-h-11"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        All leads
      </Link>
      <PageHeader
        title={lead.businessName}
        action={
          wrong ? undefined : (
            <div className="flex flex-wrap gap-2">
              {email ? (
                <Button asChild variant="outline">
                  <a href={`mailto:${email.value}`}>
                    <Mail aria-hidden="true" />
                    Email
                  </a>
                </Button>
              ) : null}
              {phone ? (
                <Button asChild>
                  <a href={telHref(phone.value)}>
                    <Phone aria-hidden="true" />
                    Call {phone.value}
                  </a>
                </Button>
              ) : null}
            </div>
          )
        }
      >
        <span>{BUSINESS_TYPES[lead.businessType as BusinessType]}</span>
        <span>
          {lead.city}, {lead.county} County
        </span>
        {incorrect ? <StatusMark status={PERMIT_STATUSES.incorrect} /> : null}
      </PageHeader>

      {incorrect ? (
        <p
          role="status"
          className="mb-6 rounded-md border border-error/30 bg-error-surface px-3 py-2"
        >
          We found that this lead is incorrect. It no longer counts toward your guarantee. What we
          sent you is kept below.
        </p>
      ) : null}

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="grid min-w-0 gap-6">
        <Facts title="Opportunity overview" intro={lead.reason}>
          <FactRow
            label="What this is based on"
            value={[
              EVIDENCE_SOURCES[lead.evidenceSource as EvidenceSource],
              lead.evidenceDetail,
            ]
              .filter(Boolean)
              .join(": ")}
            evidence={dated(lead.evidenceConfirmedAt, "Reviewed")}
          />
          <FactRow label="Project description" value={lead.description} evidence={{ kind: "permit" }} />
          <FactRow
            label="Property address"
            value={`${lead.address}, ${lead.city}${lead.state ? `, ${lead.state}` : ""}`}
            evidence={{ kind: "permit" }}
          />
          <FactRow
            label="Permit issue date"
            value={formatDay(lead.issueDate)}
            evidence={{ kind: "permit" }}
          />
        </Facts>

        <Facts title="Business contact">
          <FactRow label="Ask for" value={lead.askForTitle} evidence={dated(lead.reviewedAt, "Reviewed")} />
          <FactRow label="Business phone" value={phone?.value} evidence={contactEvidence(phone)} />
          <FactRow label="Business email" value={email?.value} evidence={contactEvidence(email)} />
        </Facts>

        <Facts title="Project information">
          <FactRow label="Permit number" value={lead.permitNumber} evidence={{ kind: "permit" }} />
          <FactRow
            label="Project type"
            value={PROJECT_TYPES[lead.projectType as ProjectType]}
            evidence={{ kind: "permit" }}
          />
        </Facts>

        {extras.length ? (
          <Facts title="Extra details" note="Included when we can find them">
            {extras.map((key) => {
              const { value, source: from, verifiedOn } = lead.details[key];
              const evidence: Evidence =
                from === "permit"
                  ? { kind: "permit" }
                  : from === "verified" && verifiedOn
                    ? { kind: "verified", on: formatDay(verifiedOn) }
                    : // Anything not shown to be verified is never presented as fact.
                      { kind: "estimate" };
              return <FactRow key={key} label={DETAILS[key]} value={value} evidence={evidence} />;
            })}
          </Facts>
        ) : null}

        <section aria-label="Source">
          <h2 className="text-section font-semibold">Source</h2>
          <p className="mt-1 wrap-anywhere">
            {lead.authority} permit <span className="font-mono">{lead.permitNumber}</span>, issued{" "}
            {formatDay(lead.issueDate)}. Permits are public records you can look up with the county by
            number.
          </p>
          {source ? (
            <a
              href={source}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-primary underline underline-offset-2 phone:min-h-11"
            >
              Permit source
              <ExternalLink aria-hidden="true" className="size-3.5" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ) : null}
          <details>
<summary className="cursor-pointer text-primary phone:flex phone:min-h-11 phone:items-center">How we label facts</summary>
<p className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
            <span className="text-xs text-muted-foreground">How we label facts:</span>
            <EvidenceMark evidence={{ kind: "permit" }} />
            <EvidenceMark evidence={{ kind: "estimate" }} />
            <span className="text-xs text-primary">Verified or Reviewed, with a date</span>
          </p>
</details>
        </section>

          <Dispute
            id={found.id}
            dispute={
              dispute && {
                ...dispute,
                openedOn: day(dispute.openedAt),
              }
            }
            until={found.canDispute ? formatDay(found.disputeUntil) : null}
          />
        </div>

        <Tracking
          key={found.id}
          id={found.id}
          status={found.status}
          notes={found.notes.map((note) => ({ id: note.id, body: note.body, on: day(note.at) }))}
        />
      </div>
    </div>
  );
}
