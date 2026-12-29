import type { Metadata } from "next";
import Link from "next/link";
import { FileText } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { PageHeader, StatStrip } from "@/components/page";
import { GuaranteeMeter } from "@/components/slot-meter";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { GUARANTEED_LEADS, TARGET_LEADS } from "@/lib/billing/plan";
import { getLeadSummary } from "@/lib/customer-leads/queries";
import { dayOf, formatDay } from "@/lib/dates";
import { BUSINESS_TYPES, PROJECT_TYPES, type BusinessType, type ProjectType } from "@/lib/domain";
import { requireCustomer } from "@/lib/permissions";
import {
  dateOf,
  formatRange,
  getMySubscription,
  getOutreachCounts,
  listMyReports,
  listRecentLeads,
} from "@/lib/reports/customer";
import { LEAD_STATUSES, SUBSCRIPTION_STATUSES, type LeadStatus } from "@/lib/ui/statuses";

export const metadata: Metadata = { title: "Overview" };

type Lead = Awaited<ReturnType<typeof listRecentLeads>>[number];

const month = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long" });

const heading = "flex items-baseline justify-between gap-3 text-section font-semibold";
const allLink =
  "font-normal text-primary underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center";

export default async function DashboardPage() {
  const viewer = await requireCustomer();
  const firstName = viewer.name.split(/\s+/)[0];
  const [subscription, counts, summary, leads, reports] = await Promise.all([
    getMySubscription(viewer.company.blocked),
    getOutreachCounts(),
    getLeadSummary(),
    listRecentLeads(),
    listMyReports(),
  ]);
  const { period, delivered, next } = subscription;
  const since = summary.since
    ? `since ${month.format(new Date(`${dayOf(new Date(summary.since))}T00:00:00Z`))}`
    : "so far";
  const met = delivered >= GUARANTEED_LEADS;

  return (
    <>
      <PageHeader
        title={firstName ? `Hello, ${firstName}` : "Hello"}
        action={
          counts.toContact ? (
            <Button asChild>
              <Link href="/leads?status=not_contacted">
                Contact {counts.toContact} new {counts.toContact === 1 ? "lead" : "leads"}
              </Link>
            </Button>
          ) : null
        }
      >
        <span className="text-foreground">{viewer.company.name}</span>
        {period ? <span>Billing period {formatRange(period.startsOn, period.lastDay)}</span> : null}
        <StatusMark
          status={
            SUBSCRIPTION_STATUSES[viewer.company.blocked ? "on_hold" : subscription.access]
          }
        />
      </PageHeader>

      <div className="grid gap-6">
        {!viewer.company.blocked && subscription.access !== "active" ? (
          <p className="flex flex-wrap items-center gap-x-3 rounded-md border px-3 py-2">
            <span>
              {subscription.access === "none"
                ? "You don't have a subscription, so no new leads are on the way."
                : "Your last payment didn't go through."}
            </span>
            <Link href="/billing" className={allLink}>
              Go to billing
            </Link>
          </p>
        ) : null}
        <StatStrip
          stats={[
            {
              label: "Qualified leads this period",
              value: delivered,
              note: period ? `since ${formatDay(period.startsOn)}` : "No current period",
            },
            { label: "Leads contacted", value: counts.contacted, note: `of ${counts.total} ${since}` },
            { label: "Interested businesses", value: counts.interested, note: "incl. quotes requested" },
            { label: "Contracts won", value: counts.won, note: since },
          ]}
        />

        {period ? (
          <section
            aria-label="Monthly guarantee"
            className="grid gap-4 rounded-lg border p-4 lg:grid-cols-2 lg:items-center"
          >
            <div className="grid min-w-0 gap-2">
              <h2 className="text-section font-semibold">
                {delivered} of {GUARANTEED_LEADS} guaranteed leads delivered
              </h2>
              <GuaranteeMeter delivered={delivered} />
              <p className="text-xs text-muted-foreground">
                Guaranteed: {GUARANTEED_LEADS}. Target: {TARGET_LEADS}, not guaranteed.
              </p>
            </div>
            <div>
              <h3 className="font-semibold">
                {met
                  ? "Monthly guarantee: met for this period"
                  : `${GUARANTEED_LEADS - delivered} more to meet this period's guarantee`}
              </h3>
              <p className="text-muted-foreground">
                Both reports in this period count together.{" "}
                {met
                  ? "A lead later found incorrect stops counting."
                  : "If we deliver fewer than six, we refund the period's full price."}
              </p>
            </div>
          </section>
        ) : null}

        {!counts.total ? (
          <EmptyState title="Your first leads are on the way">
            Leads show up here with your first report.
            {next && next !== "preparing" ? ` It is due ${formatDay(next)}.` : ""}
          </EmptyState>
        ) : (
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_260px]">
            <section aria-labelledby="recent-leads" className="grid min-w-0 gap-2">
              <div className={heading}>
                <h2 id="recent-leads">Recent leads</h2>
                <Link href="/leads" className={allLink}>
                  All leads
                </Link>
              </div>
              <DataTable
                label="Recent leads"
                rows={leads}
                rowKey={(lead: Lead) => lead.id}
                columns={[
                  {
                    key: "business",
                    header: "Business",
                    cell: (lead) => (
                      <>
                        <Link
                          href={`/leads/${lead.id}`}
                          className="wrap-anywhere underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
                        >
                          {lead.business_name}
                        </Link>
                        {lead.incorrect ? (
                          <span className="block text-xs font-normal text-destructive">
                            Incorrect
                          </span>
                        ) : lead.dispute_outcome === "confirmed" ? (
                          <span className="block text-xs font-normal text-muted-foreground">
                            Dispute confirmed
                          </span>
                        ) : null}
                      </>
                    ),
                  },
                  {
                    key: "type",
                    header: "Type",
                    className: "compact:hidden phone:block",
                    cell: (lead) => BUSINESS_TYPES[lead.business_type as BusinessType],
                  },
                  { key: "location", header: "Location", cell: (lead) => lead.city },
                  {
                    key: "project",
                    header: "Project",
                    className: "compact:hidden phone:block",
                    cell: (lead) => PROJECT_TYPES[lead.project_type as ProjectType],
                  },
                  {
                    key: "issued",
                    header: "Permit date",
                    cell: (lead) => (
                      <span className="whitespace-nowrap">{formatDay(lead.issue_date)}</span>
                    ),
                  },
                  {
                    key: "status",
                    header: "Status",
                    cell: (lead) => <StatusMark status={LEAD_STATUSES[lead.status as LeadStatus]} />,
                  },
                ]}
              />
            </section>

            <section aria-labelledby="recent-reports" className="grid gap-2">
              <div className={heading}>
                <h2 id="recent-reports">Recent reports</h2>
                <Link href="/reports" className={allLink}>
                  All reports
                </Link>
              </div>
              {reports.length ? (
                <ul className="border-t">
                  {reports.slice(0, 2).map((report) => (
                    <li key={report.id} className="border-b">
                      <Link
                        href={`/reports/${report.id}`}
                        className="flex items-center gap-3 px-1 py-3 hover:bg-surface"
                      >
                        <FileText aria-hidden="true" className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{report.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            Delivered {dateOf(report.sentAt)}
                          </span>
                        </span>
                        <span>
                          {report.assignmentIds.length}{" "}
                          {report.assignmentIds.length === 1 ? "lead" : "leads"}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">No reports yet.</p>
              )}
              {next ? (
                <p className="text-xs text-muted-foreground">
                  {next === "preparing"
                    ? "Your next report is being prepared."
                    : `Next report is due ${formatDay(next)}.`}
                </p>
              ) : null}
            </section>
          </div>
        )}
      </div>
    </>
  );
}
