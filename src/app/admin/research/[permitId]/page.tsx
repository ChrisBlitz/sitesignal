import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { loadContactQueue, loadContacts } from "@/lib/contacts/load";
import { dayOf, formatDay } from "@/lib/dates";
import { loadPermitIdentity } from "@/lib/identity/load";
import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";
import {
  getConflicts,
  getEarlyWatch,
  getResearch,
  getSuggestions,
  listLeadEvents,
  listQueue,
} from "@/lib/leads/queries";
import { requireAdmin } from "@/lib/permissions";
import { loadReview } from "@/lib/review/load";
import { opportunityFor } from "@/lib/permits/opportunity";
import { getPermit, listCountyRecords } from "@/lib/permits/queries";
import { createClient } from "@/lib/supabase/server";
import { PERMIT_STATUSES, type PermitStatus, type ResearchStatus } from "@/lib/ui/statuses";
import { BLANK_DRAFT } from "@/lib/validation/lead";
import { ConflictWarning } from "../../conflict-warning";
import { OpportunityPanel } from "../../opportunity-panel";
import { Concerns } from "../../queue/concerns";
import { Decided } from "../decided";
import { ResearchHistory } from "../history";
import { IdentityPanel } from "../identity-panel";
import { ResearchQueue } from "../queue";
import { ResearchForm } from "../research-form";
import { SuggestionPanel } from "../suggestion-panel";
import { loadFindings } from "@/lib/enrichment/report";
import { suggestionFor } from "@/lib/research/suggest";

export const metadata: Metadata = { title: "Lead research" };

const DONE: Record<string, { message: string; while: PermitStatus }> = {
  qualified: { message: "Lead qualified.", while: "qualified" },
  early_watch: { message: "Saved to Early Watch.", while: "early_watch" },
  not_relevant: { message: "Marked not relevant.", while: "not_relevant" },
  reopened: { message: "Returned to research.", while: "in_research" },
  incorrect: { message: "Marked incorrect.", while: "incorrect" },
};

export default async function ResearchPermitPage({
  params,
  searchParams,
}: PageProps<"/admin/research/[permitId]">) {
  await requireAdmin();
  const { permitId } = await params;
  const permit = z.uuid().safeParse(permitId).success ? await getPermit(permitId) : null;
  if (!permit) notFound();
  const [research, queue, suggestions, conflicts] = await Promise.all([
    getResearch(permit.id),
    listQueue(),
    getSuggestions(permit.id),
    getConflicts(permit.id),
  ]);
  const events = await listLeadEvents(
    research?.id ?? null,
    research?.permits.map((p) => p.id) ?? [permit.id],
  );
  const { saved, grouped, done } = await searchParams;
  const status = permit.research_status as ResearchStatus;
  const shown = permit.display_status as PermitStatus;
  // A message stays in the address, so it shows only while it is still true.
  const outcome = typeof done === "string" && Object.hasOwn(DONE, done) ? DONE[done] : null;
  const notice =
    saved === "1" && status === "in_research"
      ? "Draft saved."
      : grouped === "1"
        ? "Permits updated."
        : outcome?.while === shown
          ? outcome.message
          : null;
  const waiting =
    status === "early_watch"
      ? await getEarlyWatch(research?.permits.map((p) => p.id) ?? [permit.id])
      : null;

  // The lead's number, issue date, project type and address come from its main permit.
  const main = research?.permits.find((p) => p.id === research.mainPermitId) ?? permit;
  const open = status === "new" || status === "in_research";
  const projectType = main.project_type as ProjectType;
  const opportunity = opportunityFor(main, await listCountyRecords(main.id));
  // Of the permit being viewed: a lead's permits each keep their own record.
  const supabase = await createClient();
  const identity = permit.removed_at ? null : await loadPermitIdentity(supabase, permit, research?.id ?? null);
  const [contacts, contactQueue] = identity
    ? await Promise.all([
        loadContacts(supabase, permit.id, identity.candidates.map((c) => c.group)),
        loadContactQueue(supabase),
      ])
    : [new Map(), []];

  // What research says against this permit's lead, if it has one.
  const [review] = research ? await loadReview(supabase, research.id) : [];

  const [finding] = open && !permit.removed_at ? await loadFindings(supabase, new Date(), permit.id) : [];
  const suggestion = finding
    ? suggestionFor(
        {
          number: permit.permit_number,
          address: permit.address,
          city: permit.city,
          projectType: permit.project_type as ProjectType,
          issueDate: permit.issue_date,
          description: permit.description,
        },
        finding,
      )
    : null;

  const record = (
    <>
        {review ? <Concerns lead={review} /> : null}
        <ConflictWarning conflicts={conflicts} status={shown} />
        {main.county && !main.county.is_live ? (
          <p className="rounded-md border border-warning/40 px-3 py-2 text-warning-foreground">
            {main.county.name} County isn&apos;t live yet, so no customer can receive a lead
            from this permit.
          </p>
        ) : null}
        <OpportunityPanel opportunity={opportunity} />
        {suggestion ? <SuggestionPanel suggestion={suggestion} /> : null}
        {identity ? <IdentityPanel permit={permit} identity={identity} contacts={contacts} queue={contactQueue} /> : null}
        <section aria-labelledby="record">
          <h2 id="record" className="mb-2 text-section font-semibold">
            Original permit
          </h2>
          <div className="rounded-lg border bg-surface p-4">
          <dl className="grid grid-cols-3 gap-4 phone:grid-cols-1">
            {[
              ["Property address", `${main.address}, ${main.city}`],
              ["County", main.county?.name ?? ""],
              ["Issued", formatDay(main.issue_date)],
              ["Project type", PROJECT_TYPES[projectType]],
              ["Applicant", main.applicant || "Not found"],
              ["Issuing authority", main.authority?.name ?? ""],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-muted-on-tint">{label}</dt>
                <dd className="wrap-break-word">{value}</dd>
              </div>
            ))}
            <div className="col-span-full">
              <dt className="text-xs text-muted-on-tint">Description</dt>
              <dd className="whitespace-pre-line wrap-break-word">{main.description}</dd>
            </div>
          </dl>
            <div className="mt-4 flex flex-wrap gap-x-4">
              <a
                href={main.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-primary underline underline-offset-2 phone:min-h-11"
              >
                Source record
                <ExternalLink aria-hidden="true" className="size-3.5" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
              <Link
                href={`/admin/permits/${main.id}`}
                className="inline-flex items-center text-primary underline underline-offset-2 phone:min-h-11"
              >
                Permit page
              </Link>
            </div>
          </div>
        </section>
    </>
  );

  return (
    <>
      <Link
        href="/admin/research"
        className="mb-3 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground phone:min-h-11"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Lead research
      </Link>

      <div className="grid items-start gap-6 xl:grid-cols-[220px_minmax(0,1fr)]">
        <section aria-labelledby="queue" className="min-w-0">
          <h2 id="queue" className="mb-2 text-section font-semibold">
            Research queue {queue.total}
          </h2>
          <div className="max-h-52 overflow-y-auto rounded-lg xl:max-h-[calc(100vh-8rem)]">
            {queue.rows.length ? (
              <ResearchQueue rows={queue.rows} current={permit.id} />
            ) : (
              <p className="text-muted-foreground">Nothing left to research.</p>
            )}
          </div>
          {queue.total > queue.rows.length ? (
            <Link href="/admin/research" className="mt-2 inline-block text-primary underline">
              See all {queue.total}
            </Link>
          ) : null}
        </section>

        <div className="min-w-0">
          <PageHeader title={research?.draft.businessName || `${main.address}, ${main.city}`}>
            <span className="font-mono">{main.permit_number}</span>
            <StatusMark status={PERMIT_STATUSES[shown]} />
          </PageHeader>

          {permit.removed_at ? (
            <EmptyState
              title="This permit can't be researched"
              action={
                <Button asChild variant="outline">
                  <Link href={`/admin/permits/${permit.id}`}>View the permit</Link>
                </Button>
              }
            >
              It was removed.
            </EmptyState>
          ) : !open ? (
            <div className="grid max-w-3xl gap-6">
              {notice ? (
                <p role="status" className="rounded-md border bg-surface px-3 py-2">
                  {notice}
                </p>
              ) : null}
              <Decided
                permitId={permit.id}
                status={status}
                research={research}
                waiting={waiting}
                permitVersion={permit.updated_at}
                reason={
                  // The decision that set this status, the lead's own first.
                  (
                    events.find((e) => e.kind === status && e.lead_id === (research?.id ?? null)) ??
                    events.find((e) => e.kind === status)
                  )?.reason ?? ""
                }
              />
              {record}
              <ResearchHistory events={events} />
            </div>
          ) : (
            <ResearchForm
              key={research?.version ?? "new"}
              permitId={permit.id}
              leadId={research?.id ?? null}
              today={dayOf(new Date())}
              permitVersion={permit.updated_at}
              version={research?.version ?? null}
              saved={research?.draft ?? BLANK_DRAFT}
              checked={research?.checked ?? null}
              delivered={research?.delivered ?? false}
              notice={notice}
              group={{
                permitId: permit.id,
                lead: research && {
                  id: research.id,
                  version: research.version,
                  mainPermitId: research.mainPermitId,
                  permits: research.permits.map((p) => ({
                    id: p.id,
                    number: p.permit_number,
                    address: `${p.address}, ${p.city}`,
                  })),
                },
                similar: suggestions.leads.map((other) => ({
                  leadId: other.lead_id,
                  name: other.business_name,
                  address: `${other.address}, ${other.city}`,
                  permitId: other.permitId,
                  version: other.version,
                  status: other.status as PermitStatus,
                  sameLocation: other.same_location,
                })),
                nearby: suggestions.nearby.map((p) => ({
                  id: p.permit_id,
                  number: p.permit_number,
                  address: `${p.address}, ${p.city}`,
                })),
              }}
              facts={{
                address: `${main.address}, ${main.city}`,
                projectType,
                issueDate: main.issue_date,
                permitNumber: main.permit_number,
              }}
            >
              {record}
            </ResearchForm>
          )}
          {open && !permit.removed_at && events.length ? (
            <div className="mt-6 max-w-3xl">
              <ResearchHistory events={events} />
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
