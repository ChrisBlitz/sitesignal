import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, Pencil, Search } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/page";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { dayOf, formatDay } from "@/lib/dates";
import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";
import { getConflicts } from "@/lib/leads/queries";
import { requireAdmin } from "@/lib/permissions";
import { opportunityFor } from "@/lib/permits/opportunity";
import { getPermit, listCountyRecords, listPermitEdits } from "@/lib/permits/queries";
import { PERMIT_STATUSES, type PermitStatus } from "@/lib/ui/statuses";
import { ConflictWarning } from "../../conflict-warning";
import { OpportunityPanel } from "../../opportunity-panel";
import { RemoveImported } from "../remove-imported";
import { CountyRecords } from "./county-records";
import { EditHistory } from "./history";

export const metadata: Metadata = { title: "Permit" };

export default async function PermitPage({
  params,
  searchParams,
}: PageProps<"/admin/permits/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const permit = z.uuid().safeParse(id).success ? await getPermit(id) : null;
  if (!permit) notFound();
  const { added, saved, corrected } = await searchParams;
  const notice =
    added === "1"
      ? "Permit added."
      : saved === "1"
        ? "Changes saved."
        : corrected === "1"
          ? "Correction saved."
          : null;
  const [edits, records, conflicts] = await Promise.all([
    listPermitEdits(permit.id),
    listCountyRecords(permit.id),
    getConflicts(permit.id),
  ]);
  const removed = permit.removed_at !== null;
  const isNew = permit.research_status === "new";

  const facts: [string, string][] = [
    ["Issuing authority", permit.authority?.name ?? ""],
    ["County", permit.county?.name ?? ""],
    ["Issued", formatDay(permit.issue_date)],
    ["Project type", PROJECT_TYPES[permit.project_type as ProjectType]],
    ["Applicant", permit.applicant || "Not found"],
    ["Added", formatDay(dayOf(new Date(permit.created_at)))],
  ];

  return (
    <>
      <Link
        href="/admin/permits"
        className="mb-3 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground phone:min-h-11"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Permits
      </Link>
      {notice ? (
        <p role="status" className="mb-4 rounded-md border bg-surface px-3 py-2">
          {notice}
        </p>
      ) : null}
      <PageHeader
        title={`${permit.address}, ${permit.city}`}
        action={
          removed ? undefined : (
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href={`/admin/research/${permit.id}`}>
                  <Search aria-hidden="true" />
                  {isNew ? "Start research" : "Open research"}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/admin/permits/${permit.id}/edit`}>
                  <Pencil aria-hidden="true" />
                  {isNew ? "Edit permit" : "Correct permit"}
                </Link>
              </Button>
            </div>
          )
        }
      >
        <span className="font-mono">{permit.permit_number}</span>
        <StatusMark status={PERMIT_STATUSES[permit.display_status as PermitStatus]} />
      </PageHeader>
      {conflicts.length ? (
        <div className="mb-4 max-w-2xl">
          <ConflictWarning conflicts={conflicts} status={permit.display_status as PermitStatus} />
        </div>
      ) : null}
      {removed ? (
        <p className="mb-4 rounded-md border border-warning/40 px-3 py-2 text-warning-foreground">
          This imported permit was removed on {formatDay(dayOf(new Date(permit.removed_at!)))}. It is
          kept for the record and left out of the permit list.
        </p>
      ) : null}
      {permit.county && !permit.county.is_live ? (
        <p className="mb-4 rounded-md border border-warning/40 px-3 py-2 text-warning-foreground">
          {permit.county.name} County isn&apos;t live yet, so no customer can receive a lead from
          this permit.
        </p>
      ) : null}
      <section aria-labelledby="record" className="max-w-2xl">
        <h2 id="record" className="mb-2 text-section font-semibold">
          Original permit
        </h2>
        <dl className="grid grid-cols-3 gap-4 rounded-lg border bg-surface p-4 phone:grid-cols-1">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-on-tint">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          <div className="col-span-full">
            <dt className="text-xs text-muted-on-tint">Description</dt>
            <dd className="whitespace-pre-line wrap-break-word">{permit.description}</dd>
          </div>
          <div className="col-span-full">
            <dt className="text-xs text-muted-on-tint">Source</dt>
            <dd className="break-all">
              <a
                href={permit.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-primary underline underline-offset-2 phone:min-h-11"
              >
                {permit.source_url}
                <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </dd>
          </div>
        </dl>
      </section>
      {removed ? null : (
        <div className="mt-6 max-w-2xl">
          <OpportunityPanel opportunity={opportunityFor(permit, records)} />
        </div>
      )}
      {permit.import_id && isNew && !removed ? (
        <div className="mt-6 max-w-2xl">
          <RemoveImported target={{ permitId: permit.id }} label="Remove imported permit" />
        </div>
      ) : null}
      <CountyRecords records={records} />
      <EditHistory edits={edits} />
    </>
  );
}
