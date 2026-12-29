import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { PageHeader, StatStrip } from "@/components/page";
import { EmptyState } from "@/components/states";
import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";
import { requireAdmin } from "@/lib/permissions";
import { EXCLUSIONS, PERMIT_CLASSES, type Exclusion } from "@/lib/permits/classify";
import { loadOpportunities, summarise, type Group } from "@/lib/permits/opportunity";
import { countCountyLeftOut } from "@/lib/permits/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Permit summary" };

const month = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

function Breakdown({ title, first, rows }: { title: string; first: string; rows: Group[] }) {
  return (
    <section>
      <h2 className="mb-2 text-section font-semibold">{title}</h2>
      <DataTable
        label={title}
        rows={rows}
        rowKey={(row) => row.label}
        columns={[
          { key: "label", header: first, cell: (row) => row.label },
          ...Object.entries(PERMIT_CLASSES).map(([kind, label]) => ({
            key: kind,
            header: label,
            align: "right" as const,
            cell: (row: Group) => (
              <>
                <span className="hidden phone:inline">{label}: </span>
                {row[kind as keyof typeof PERMIT_CLASSES]}
              </>
            ),
          })),
          {
            key: "total",
            header: "Total",
            align: "right",
            cell: (row) => (
              <>
                <span className="hidden phone:inline">Total: </span>
                {row.total}
              </>
            ),
          },
        ]}
      />
    </section>
  );
}

export default async function PermitSummaryPage() {
  await requireAdmin();
  const [rows, leftOut] = await Promise.all([
    createClient().then((supabase) => loadOpportunities(supabase)),
    countCountyLeftOut(),
  ]);
  const summary = summarise(rows);

  return (
    <>
      <Link
        href="/admin/research"
        className="mb-3 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground phone:min-h-11"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Lead research
      </Link>
      <PageHeader title="Permit summary">
        <span>
          Permit activity, not leads. None of these counts are qualified leads or count toward the
          guarantee.
        </span>
      </PageHeader>

      {rows.length === 0 ? (
        <EmptyState title="No permits yet">Add or import permits to see them counted.</EmptyState>
      ) : (
        <div className="grid max-w-4xl gap-6">
          <StatStrip
            stats={[
              { label: "Permits held", value: summary.all.total, note: `${summary.addresses} addresses` },
              {
                label: "Worth researching",
                value: summary.toResearch,
                note: `${summary.toResearchAddresses} addresses`,
              },
              { label: "Excluded", value: summary.all.excluded },
              { label: "Left out of county files", value: leftOut, note: "Never imported" },
            ]}
          />
          <Breakdown
            title="By month issued"
            first="Month"
            rows={summary.byMonth.map((row) => ({
              ...row,
              label: month.format(new Date(`${row.label}-01T00:00:00Z`)),
            }))}
          />
          <Breakdown
            title="By project type"
            first="Project type (county work class)"
            rows={summary.byType.map((row) => ({
              ...row,
              label: PROJECT_TYPES[row.label as ProjectType],
            }))}
          />
          {summary.exclusions.length ? (
            <section>
              <h2 className="mb-2 text-section font-semibold">Why permits are excluded</h2>
              <DataTable
                label="Why permits are excluded"
                rows={summary.exclusions}
                rowKey={(row) => row.reason}
                columns={[
                  { key: "reason", header: "Reason", cell: (row) => EXCLUSIONS[row.reason as Exclusion] },
                  {
                    key: "count",
                    header: "Permits",
                    align: "right",
                    cell: (row) => (
                      <>
                        <span className="hidden phone:inline">Permits: </span>
                        {row.count}
                      </>
                    ),
                  },
                ]}
              />
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}
