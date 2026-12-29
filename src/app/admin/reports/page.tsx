import type { Metadata } from "next";
import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { SlotMeter } from "@/components/slot-meter";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { GUARANTEED_LEADS } from "@/lib/billing/plan";
import { formatDay } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { reportName } from "@/lib/reports/due";
import { listDueReports } from "@/lib/reports/queries";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  await requireAdmin();
  const rows = await listDueReports();
  return (
    <>
      <PageHeader title="Reports">
        <span role="status">
          {rows.length} {rows.length === 1 ? "report" : "reports"} due this period
        </span>
      </PageHeader>
      {rows.length ? (
        <DataTable
          label="Reports due"
          rows={rows}
          rowKey={(row) => row.company_id}
          columns={[
            {
              key: "company",
              header: "Customer",
              cell: (row) => (
                <Link
                  href={`/admin/reports/${row.company_id}`}
                  className="wrap-anywhere underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
                >
                  {row.name}
                </Link>
              ),
            },
            { key: "report", header: "Report", cell: (row) => (row.due ? reportName(row.due.number) : "Earlier report") },
            {
              key: "due",
              header: "Due",
              cell: (row) =>
                row.due ? (
                  <>
                    <span className="block whitespace-nowrap">{formatDay(row.due.due)}</span>
                    {row.due.overdue ? (
                      <span className="block text-xs text-destructive">Overdue</span>
                    ) : null}
                  </>
                ) : (
                  "-"
                ),
            },
            {
              key: "leads",
              header: "Leads ready",
              cell: (row) => (
                <>
                  <span className="block whitespace-nowrap">{row.ready_leads} ready</span>
                  {row.held_leads ? (
                    <span className="block text-xs text-warning-foreground">
                      {row.held_leads} held back
                    </span>
                  ) : null}
                </>
              ),
            },
            {
              key: "guarantee",
              header: "Sent this period",
              className: "compact:hidden",
              cell: (row) => (
                <span className="flex items-center gap-2">
                  <SlotMeter
                    filled={row.delivered_leads}
                    total={GUARANTEED_LEADS}
                    label={`${row.delivered_leads} of ${GUARANTEED_LEADS} guaranteed leads sent`}
                  />
                  <span aria-hidden="true" className="whitespace-nowrap">
                    {row.delivered_leads} of {GUARANTEED_LEADS}
                  </span>
                </span>
              ),
            },
            {
              key: "status",
              header: "Status",
              cell: (row) => (
                <StatusMark
                  status={
                    row.unsettled
                      ? { label: "Send unconfirmed", shape: "solid", tone: "warning" }
                      : row.ready_leads
                      ? { label: "Ready to review", shape: "half", tone: "navy" }
                      : { label: "No leads yet", shape: "dashed", tone: "neutral" }
                  }
                />
              ),
            },
          ]}
        />
      ) : (
        <EmptyState title="No reports due">
          A company appears here while it has an active subscription and is owed a report this period.
        </EmptyState>
      )}
    </>
  );
}
