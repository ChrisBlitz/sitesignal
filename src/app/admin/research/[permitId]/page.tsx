import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/dates";
import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";
import { getConflicts, getResearch, getSuggestions, listQueue } from "@/lib/leads/queries";
import { requireAdmin } from "@/lib/permissions";
import { getPermit } from "@/lib/permits/queries";
import { RESEARCH_STATUSES, type ResearchStatus } from "@/lib/ui/statuses";
import { BLANK_DRAFT } from "@/lib/validation/lead";
import { ConflictWarning } from "../../conflict-warning";
import { ResearchQueue } from "../queue";
import { ResearchForm } from "../research-form";

export const metadata: Metadata = { title: "Lead research" };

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
  const { saved, grouped } = await searchParams;
  const notice = saved === "1" ? "Draft saved." : grouped === "1" ? "Permits updated." : null;

  // The lead's number, issue date, project type and address come from its main permit.
  const main = research?.permits.find((p) => p.id === research.mainPermitId) ?? permit;
  const open =
    !permit.removed_at && (permit.research_status === "new" || permit.research_status === "in_research");
  const projectType = main.project_type as ProjectType;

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
            <StatusMark status={RESEARCH_STATUSES[permit.research_status as ResearchStatus]} />
          </PageHeader>

          {!open ? (
            <EmptyState
              title="This permit can't be researched"
              action={
                <Button asChild variant="outline">
                  <Link href={`/admin/permits/${permit.id}`}>View the permit</Link>
                </Button>
              }
            >
              It was removed or its research is finished.
            </EmptyState>
          ) : (
            <ResearchForm
              key={research?.version ?? "new"}
              permitId={permit.id}
              version={research?.version ?? null}
              saved={research?.draft ?? BLANK_DRAFT}
              checked={research?.checked ?? null}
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
              <ConflictWarning conflicts={conflicts} />
              {main.county && !main.county.is_live ? (
                <p className="rounded-md border border-warning/40 px-3 py-2 text-warning-foreground">
                  {main.county.name} County isn&apos;t live yet, so no customer can receive a lead
                  from this permit.
                </p>
              ) : null}
              <section aria-labelledby="record">
                <h2 id="record" className="mb-2 text-section font-semibold">
                  Original permit
                </h2>
                <dl className="grid grid-cols-3 gap-4 rounded-lg border bg-surface p-4 phone:grid-cols-1">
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
                  <div className="col-span-full flex flex-wrap gap-x-4">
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
                </dl>
              </section>
            </ResearchForm>
          )}
        </div>
      </div>
    </>
  );
}
