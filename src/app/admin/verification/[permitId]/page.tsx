import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/page";
import { StatusMark } from "@/components/status-mark";
import { dayOf, formatDay } from "@/lib/dates";
import { EVIDENCE_KINDS, type EvidenceKind } from "@/lib/identity/support";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { loadVerification, type VerificationRecord } from "@/lib/verification/load";
import {
  ATTEMPTS,
  contactNote,
  DIMENSIONS,
  hasUnit,
  isRelevant,
  KNOWLEDGE,
  knowledgeOf,
  ROLES_ANSWERING,
  METHODS,
  nextAction,
  OUTCOMES,
  VALUE_TAGS,
  VERIFICATION_STATUSES,
  type AnsweringRole,
  type Attempt,
  type Dimension,
  type Method,
  type Outcome,
  type ValueTag,
} from "@/lib/verification/status";
import { AssessButton, AttemptButton, RecordButton } from "../buttons";

export const metadata: Metadata = { title: "Verify candidate" };

const dayAt = (at: string) => formatDay(dayOf(new Date(at)));

const by = (r: VerificationRecord) =>
  r.dimension === "attempt" ? ATTEMPTS[r.method as Attempt] : METHODS[r.method as Method];

/** One record in words. */
const said = (r: VerificationRecord) =>
  r.dimension === "queued"
    ? "Added to the verification list"
    : r.dimension === "attempt"
      ? ATTEMPTS[r.method as Attempt]
      : [
        `${DIMENSIONS[r.dimension as Dimension]}: ${OUTCOMES[r.outcome as Outcome]}`,
        r.previous_outcome ? `was ${OUTCOMES[r.previous_outcome as Outcome]}` : "",
        METHODS[r.method as Method],
        r.spoke_with ? `answered by: ${ROLES_ANSWERING[r.spoke_with as AnsweringRole] ?? r.spoke_with}` : "",
      ]
        .filter(Boolean)
        .join(" · ");

export default async function VerifyPage({ params }: PageProps<"/admin/verification/[permitId]">) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).permitId);
  if (!id.success) notFound();
  const [c] = await loadVerification(await createClient(), id.data);
  if (!c) notFound();
  const today = dayOf(new Date());
  const dimensions = (Object.keys(DIMENSIONS) as Dimension[]).filter((d) => d !== "suite" || hasUnit(c.address));

  // What research holds on each thing, which is never a confirmation.
  const found: Record<Dimension, boolean> = {
    business: c.names.length > 0,
    address: c.evidence.some((e) => e.namesAddress),
    suite: c.evidence.some((e) => e.namesUnit),
    occupancy: false,
    contact: c.contacts.length > 0,
    opportunity: false,
  };
  const relevance = c.tags.length
    ? isRelevant(c.tags)
      ? "Judged a likely prospect"
      : "Not judged a prospect"
    : "Unknown";
  const kinds = c.tags.filter((t) => ["post_construction", "recurring_office", "medical_office"].includes(t));

  // What each source says, set side by side. Disagreements are for a person to settle.
  const sources = [
    { from: "County permit", name: "", address: c.address, suite: "", says: c.description, url: c.sourceUrl },
    ...c.evidence.map((e) => ({
      from: EVIDENCE_KINDS[e.kind as EvidenceKind],
      name: "",
      address: e.namesAddress ? "Names the address" : "Doesn't name the address",
      suite: e.namesUnit ? "Names the suite or unit" : "",
      says: e.statement,
      url: e.url,
    })),
    ...c.records
      .filter((r) => r.name_seen || r.address_seen || r.suite_seen)
      .map((r) => ({
        from: `${by(r)}, ${formatDay(r.observed_on)}`,
        name: r.name_seen,
        address: r.address_seen,
        suite: r.suite_seen,
        says: r.note,
        url: r.source_url,
      })),
  ];

  return (
    <>
      <Link
        href="/admin/verification"
        className="mb-3 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground phone:min-h-11"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Verification
      </Link>
      <div className="max-w-3xl">
        <PageHeader title={c.businessName || c.address}>
          <span>{c.address}</span>
          <span className="font-mono">{c.permitNumber}</span>
          <StatusMark status={VERIFICATION_STATUSES[c.status]} />
        </PageHeader>

        <div className="grid gap-6">
          <p className="rounded-md border px-3 py-2">
            <span className="font-medium">Next: </span>
            {nextAction(c.records, c.address, c.hasContact)}.{" "}
            <Link href={`/admin/research/${c.permitId}`} className="text-primary underline underline-offset-2">
              Open in lead research
            </Link>
          </p>

          <section aria-labelledby="checks">
            <h2 id="checks" className="mb-2 text-section font-semibold">
              What&apos;s been checked
            </h2>
            <ul className="divide-y rounded-lg border">
              {dimensions.map((dimension) => {
                const r = c.latest[dimension] as VerificationRecord | undefined;
                return (
                  <li key={dimension} className="flex items-start justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="font-medium">{DIMENSIONS[dimension]}</p>
                      <p>
                        <StatusMark status={KNOWLEDGE[knowledgeOf(r, found[dimension])]} />
                      </p>
                      {r ? (
                        <p className="text-xs text-muted-foreground wrap-anywhere">
                          {OUTCOMES[r.outcome as Outcome]}. {METHODS[r.method as Method]}, {formatDay(r.observed_on)}, recorded by{" "}
                          {r.actor_email}
                          {r.note ? `. ${r.note}` : ""}
                        </p>
                      ) : null}
                    </div>
                    <RecordButton permitId={c.permitId} dimension={dimension} today={today} />
                  </li>
                );
              })}
            </ul>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <AttemptButton permitId={c.permitId} today={today} />
              <p className="text-muted-foreground">If an answer contradicts research, record it as conflicting or rejected.</p>
            </div>
          </section>

          <section aria-labelledby="sources">
            <h2 id="sources" className="mb-2 text-section font-semibold">
              What each source says
            </h2>
            {c.names.length > 1 ? (
              <p className="mb-2 wrap-anywhere">
                <span className="font-medium">Other names recorded: </span>
                {c.names.slice(1).join(", ")}
              </p>
            ) : null}
            <ul className="divide-y rounded-lg border">
              {sources.map((s, i) => (
                <li key={i} className="grid gap-1 p-3 wrap-anywhere">
                  <p className="font-medium">{s.from}</p>
                  <p>{[s.name, s.address, s.suite].filter(Boolean).join(" · ")}</p>
                  {s.says ? <p className="text-muted-foreground whitespace-pre-line">{s.says}</p> : null}
                  {s.url ? (
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex w-fit items-center gap-1 text-primary underline underline-offset-2 phone:min-h-11"
                    >
                      Open source
                      <ExternalLink aria-hidden="true" className="size-3.5" />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="contacts">
            <h2 id="contacts" className="mb-2 text-section font-semibold">
              Contacts on record
            </h2>
            {c.contacts.length ? (
              <ul>
                {c.contacts.map((contact) => (
                  <li key={contact.value} className="wrap-anywhere">
                    <span className="font-mono">{contact.value}</span>{" "}
                    <span className="text-muted-foreground">
                      {contact.from} · {contact.verified ? "Verified on the lead" : "Not verified"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">
                {contactNote(c.latest.contact?.outcome, c.contacts.length)}
                {c.latest.contact ? "" : ". Add one in lead research."}
              </p>
            )}
          </section>

          <section aria-labelledby="value">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 id="value" className="text-section font-semibold">
                Value to a cleaning company
              </h2>
              <AssessButton permitId={c.permitId} />
            </div>
            <dl className="mb-2 grid gap-1">
              <div>
                <dt className="inline font-medium">Commercial cleaning relevance: </dt>
                <dd className="inline">{relevance}</dd>
              </div>
              <div>
                <dt className="inline font-medium">Post-construction or recurring work: </dt>
                <dd className="inline">
                  {kinds.length ? kinds.map((t) => VALUE_TAGS[t as ValueTag]).join(", ") : "Unknown"}
                </dd>
              </div>
            </dl>
            {c.assessments.length ? (
              <ul className="divide-y rounded-lg border">
                {c.assessments.toReversed().map((a) => (
                  <li key={a.id} className="p-3 wrap-anywhere">
                    <p className="font-medium">{a.tags.map((t) => VALUE_TAGS[t as ValueTag]).join(", ")}</p>
                    <p>{a.rationale}</p>
                    <p className="text-xs text-muted-foreground">
                      {a.source === "customer_feedback" ? "Customer feedback" : "Own research"}, {dayAt(a.at)}, recorded by{" "}
                      {a.actor_email}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Not yet assessed.</p>
            )}
          </section>

          <section aria-labelledby="history">
            <h2 id="history" className="mb-2 text-section font-semibold">
              History
            </h2>
            <ol className="grid gap-2">
              {c.records.toReversed().map((r) => (
                <li key={r.id} className="wrap-anywhere">
                  <p>{said(r)}</p>
                  <p className="text-xs text-muted-foreground">
                    {dayAt(r.at)} by {r.actor_email}
                    {r.note ? `. ${r.note}` : ""}
                    {r.checked_address === c.address ? "" : `. Checked against the earlier address ${r.checked_address}, so it no longer counts.`}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </>
  );
}
