import type { Metadata } from "next";
import Link from "next/link";
import { BillingBand } from "@/components/dashboard/billing-band";
import { LeadTarget } from "@/components/dashboard/lead-target";
import { MetricCards } from "@/components/dashboard/metric-cards";
import { RecentReports } from "@/components/dashboard/recent-reports";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { TARGET_LEADS } from "@/lib/billing/plan";
import { getLeadSummary } from "@/lib/customer-leads/queries";
import { dayOf, formatDay } from "@/lib/dates";
import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";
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
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(new Date()),
  );
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <>
      <PageHeader
        title={firstName ? `${greeting}, ${firstName}.` : "Overview"}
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
        <span>{viewer.company.name}</span>
      </PageHeader>

      <div className="grid gap-4">
        <BillingBand
          period={period ? formatRange(period.startsOn, period.lastDay) : null}
          status={SUBSCRIPTION_STATUSES[viewer.company.blocked ? "on_hold" : subscription.access]}
        />
        {!viewer.company.blocked && subscription.access !== "active" ? (
          <p className="flex flex-wrap items-center gap-x-3 rounded-md border border-warning/40 px-3 py-2">
            <span className="text-warning-text">
              {subscription.access === "none"
                ? "You don't have a subscription, so no new leads are on the way."
                : "Your last payment didn't go through."}
            </span>
            <Link href="/billing" className={allLink}>
              Go to billing
            </Link>
          </p>
        ) : null}
        <MetricCards
          metrics={[
            {
              label: "Qualified leads",
              value: `${delivered} / ${TARGET_LEADS}`,
              note: "Monthly target progress",
              accent: true,
            },
            { label: "To contact", value: counts.toContact, note: "New to you" },
            { label: "Outreach started", value: counts.contacted, note: `of ${counts.total} ${since}` },
            { label: "Won", value: counts.won, note: `${counts.interested} interested` },
          ]}
        />

        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,0.8fr)]">
          {counts.total ? (
            <section aria-labelledby="recent-leads" className="grid min-w-0 gap-3 rounded-lg border p-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 id="recent-leads" className="text-section font-semibold">
                  Recent leads
                </h2>
                <Link href="/leads" className={allLink}>
                  All leads →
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
                    key: "project",
                    header: "Project",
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
          ) : (
            <EmptyState title="Your first leads are on the way">
              Leads show up here with your first report.
              {next && next !== "preparing" ? ` It is due ${formatDay(next)}.` : ""}
            </EmptyState>
          )}
          <div className="grid gap-4">
            {period ? <LeadTarget delivered={delivered} /> : null}
            <RecentReports
              next={counts.total ? next : null}
              reports={reports.slice(0, 2).map((report) => ({
                id: report.id,
                name: report.name,
                delivered: `Delivered ${dateOf(report.sentAt)}`,
                leads: report.assignmentIds.length,
              }))}
            />
          </div>
        </div>
      </div>
    </>
  );
}
