import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/page";
import { StatusMark } from "@/components/status-mark";
import { dayOf, formatDay } from "@/lib/dates";
import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";
import { requireAdmin } from "@/lib/permissions";
import { getPermit } from "@/lib/permits/queries";
import { RESEARCH_STATUSES, type ResearchStatus } from "@/lib/ui/statuses";

export const metadata: Metadata = { title: "Permit" };

export default async function PermitPage({
  params,
  searchParams,
}: PageProps<"/admin/permits/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const permit = z.uuid().safeParse(id).success ? await getPermit(id) : null;
  if (!permit) notFound();
  const added = (await searchParams).added === "1";

  const facts: [string, string][] = [
    ["Issuing authority", permit.issuing_authority],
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
      {added ? (
        <p role="status" className="mb-4 rounded-md border bg-surface px-3 py-2">
          Permit added.
        </p>
      ) : null}
      <PageHeader title={`${permit.address}, ${permit.city}`}>
        <span className="font-mono">{permit.permit_number}</span>
        <StatusMark status={RESEARCH_STATUSES[permit.research_status as ResearchStatus]} />
      </PageHeader>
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
    </>
  );
}
