import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { PageHeader, StatStrip } from "@/components/page";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { loadVerification, type VerificationCase } from "@/lib/verification/load";
import {
  attempts,
  contactNote,
  measures,
  missing,
  nextAction,
  researchOf,
  VALUE_TAGS,
  VERIFICATION_STATUSES,
  type ValueTag,
  type VerificationStatus,
} from "@/lib/verification/status";
import { QueueButton } from "./buttons";

export const metadata: Metadata = { title: "Verification" };

export default async function VerificationPage({ searchParams }: PageProps<"/admin/verification">) {
  await requireAdmin();
  const { status } = await searchParams;
  const all = await loadVerification(await createClient());
  const filter =
    typeof status === "string" && Object.hasOwn(VERIFICATION_STATUSES, status) ? (status as VerificationStatus) : null;
  const shown = filter ? all.filter((c) => c.status === filter) : all;
  const present = (Object.keys(VERIFICATION_STATUSES) as VerificationStatus[]).filter(
    (key) => key === filter || all.some((c) => c.status === key),
  );

  return (
    <>
      <PageHeader title="Verification" action={<QueueButton />}>
        What a real person has confirmed about each candidate. Nothing is contacted from here.
      </PageHeader>

      {all.length ? (
        <>
          <section aria-label="Results so far" className="mb-6">
            <StatStrip stats={measures(all)} />
          </section>
          <nav aria-label="Statuses" className="mb-4 flex flex-wrap gap-2">
            {[null, ...present].map((key) => (
              <Link
                key={key ?? "all"}
                href={key ? `/admin/verification?status=${key}` : "/admin/verification"}
                aria-current={key === filter ? "page" : undefined}
                className="inline-flex min-h-9 items-center rounded-lg border px-3 hover:bg-surface aria-[current=page]:border-primary aria-[current=page]:bg-surface aria-[current=page]:font-medium phone:min-h-11"
              >
                {key ? VERIFICATION_STATUSES[key].label : "All"}{" "}
                {key ? all.filter((c) => c.status === key).length : all.length}
              </Link>
            ))}
          </nav>
        </>
      ) : null}

      {shown.length ? (
        <ul aria-label="Candidates" className="grid max-w-3xl gap-3">
          {shown.map((candidate) => (
            <li key={candidate.permitId}>
              <Card candidate={candidate} />
            </li>
          ))}
        </ul>
      ) : all.length ? (
        <EmptyState
          title="Nothing has this status"
          action={
            <Button asChild variant="outline">
              <Link href="/admin/verification">Show all</Link>
            </Button>
          }
        >
          The list has changed since this filter was chosen.
        </EmptyState>
      ) : (
        <EmptyState title="Nothing is waiting to be verified">
          Add permits by number to start a verification list.
        </EmptyState>
      )}
    </>
  );
}

function Card({ candidate: c }: { candidate: VerificationCase }) {
  const name = c.businessName || "No business name yet";
  const gaps = missing(c.records, c.address);
  const research = researchOf(c.records, c.address);
  return (
    <article aria-label={`${name}, permit ${c.permitNumber}`} className="grid gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-section font-semibold wrap-anywhere">
            <Link
              href={`/admin/verification/${c.permitId}`}
              className="underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
            >
              {name}
            </Link>
          </h2>
          <p className="text-xs text-muted-foreground wrap-anywhere">
            {c.address} · Permit {c.permitNumber}
          </p>
          {c.businessName && c.latest.business?.outcome !== "confirmed" ? (
            <p className="text-xs text-muted-on-tint">Name from research, not confirmed by a person</p>
          ) : null}
        </div>
        <StatusMark status={VERIFICATION_STATUSES[c.status]} />
      </div>
      <dl className="grid gap-1.5">
        <Row label="Contacts">
          {c.contacts.length ? c.contacts
                .map((contact) => `${contact.value} (${contact.verified ? "verified on the lead" : "not verified"})`)
                .join(", ") : contactNote(c.latest.contact?.outcome, c.contacts.length)}
        </Row>
        {research.found.length ? <Row label="Found online">{research.found.join(", ")}. Not confirmed.</Row> : null}
        {research.conflicts.length ? (
          <Row label="Conflicts">
            {research.conflicts.map((conflict) => (
              <span key={conflict} className="block">
                {conflict}
              </span>
            ))}
          </Row>
        ) : null}
        <Row label="Evidence">
          <span className="flex flex-wrap gap-x-3">
            {c.links.map((link) => (
              <a
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-primary underline underline-offset-2 phone:min-h-11"
              >
                {link.label}
                <ExternalLink aria-hidden="true" className="size-3.5" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            ))}
          </span>
        </Row>
        <Row label="Not confirmed">{gaps.length ? gaps.join(", ") : "Nothing"}</Row>
        {c.tags.length ? <Row label="Value (a judgement)">{c.tags.map((t) => VALUE_TAGS[t as ValueTag]).join(", ")}</Row> : null}
        {attempts(c.records) ? (
          <Row label="No answer">
            {attempts(c.records)} {attempts(c.records) === 1 ? "attempt" : "attempts"}
          </Row>
        ) : null}
        <Row label="Lead">{c.qualified ? (c.assignable ? "Qualified and assignable" : "Qualified") : "Not qualified"}</Row>
        <Row label="Next">{nextAction(c.records, c.address, c.hasContact)}</Row>
      </dl>
    </article>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-2 phone:grid-cols-1 phone:gap-0">
      <dt className="text-xs text-muted-on-tint">{label}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}
