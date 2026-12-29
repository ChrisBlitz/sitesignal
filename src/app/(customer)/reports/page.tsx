import type { Metadata } from "next";
import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { GUARANTEED_LEADS } from "@/lib/billing/plan";
import { formatDay } from "@/lib/dates";
import { requireCustomer } from "@/lib/permissions";
import { dateOf, formatRange, getMySubscription, listMyReports } from "@/lib/reports/customer";
import { REPORT_STATUSES } from "@/lib/ui/statuses";

export const metadata: Metadata = { title: "Reports" };

type Report = Awaited<ReturnType<typeof listMyReports>>[number];

export default async function ReportsPage() {
  const viewer = await requireCustomer();
  const [reports, { next }] = await Promise.all([
    listMyReports(),
    getMySubscription(viewer.company.blocked),
  ]);

  return (
    <>
      <PageHeader title="Reports">
        Two reports a period. Both count toward the same six-lead guarantee, in the period
        they&apos;re delivered. Each period is judged on its own.
      </PageHeader>
      {next ? (
        <p className="mb-3 flex flex-wrap items-center gap-x-3">
          <StatusMark status={REPORT_STATUSES.scheduled} />
          <span>
            {next === "preparing"
              ? "Your next report is being prepared."
              : `Next report is due ${formatDay(next)}.`}
          </span>
        </p>
      ) : null}
      {reports.some((report) => report.emailProblem) ? (
        <p className="mb-3 text-warning-foreground">
          An email didn&apos;t reach you. The report is still here to read.
        </p>
      ) : null}
      {reports.length ? (
        <DataTable
          label="Your reports"
          rows={reports}
          rowKey={(report: Report) => report.id}
          columns={[
            {
              key: "report",
              header: "Report",
              cell: (report) => (
                <Link
                  href={`/reports/${report.id}`}
                  className="text-primary underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
                >
                  {report.name}
                  <span className="sr-only">, delivered {dateOf(report.sentAt)}</span>
                </Link>
              ),
            },
            {
              key: "period",
              header: "Billing period",
              cell: (report) => formatRange(report.startsOn, report.lastDay),
            },
            {
              key: "leads",
              header: "Qualified leads",
              cell: (report) => (
                <>
                  {report.assignmentIds.length}
                  <span className="hidden phone:inline">
                    {report.assignmentIds.length === 1 ? " lead" : " leads"}
                  </span>
                </>
              ),
            },
            {
              key: "total",
              header: "Period total",
              cell: (report) => `${report.periodLeads} of ${GUARANTEED_LEADS}`,
            },
            { key: "sent", header: "Date delivered", cell: (report) => dateOf(report.sentAt) },
            {
              key: "status",
              header: "Delivery status",
              cell: (report) => (
                <StatusMark
                  status={
                    report.emailProblem ? REPORT_STATUSES.emailProblem : REPORT_STATUSES.delivered
                  }
                />
              ),
            },
          ]}
        />
      ) : (
        <EmptyState title="No reports yet">
          Your reports are kept here once we send them, along with the leads in each.
        </EmptyState>
      )}
    </>
  );
}
