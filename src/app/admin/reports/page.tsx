import type { Metadata } from "next";
import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { SlotMeter } from "@/components/slot-meter";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { GUARANTEED_LEADS } from "@/lib/billing/plan";
import { dayOf, formatDay, formatInstant } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { reportName } from "@/lib/reports/due";
import { DELIVERY } from "@/lib/reports/delivery";
import { OUTCOMES } from "@/lib/reports/outcomes";
import { getAutomation, listDueReports } from "@/lib/reports/queries";
import { emailSettings } from "@/lib/resend/rules";
import { AutomationSwitch } from "./automation";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  await requireAdmin();
  const [rows, automation] = await Promise.all([listDueReports(), getAutomation()]);
  return (
    <>
      <PageHeader title="Reports">
        <span role="status">
          {rows.length} {rows.length === 1 ? "report" : "reports"} due this period
        </span>
      </PageHeader>
      <Automation automation={automation} />
      <h2 className="mb-2 text-section font-semibold">Due</h2>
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
                    automation.paused.has(row.company_id) && !row.unsettled
                      ? { label: "Automatic delivery paused", shape: "hollow", tone: "neutral" }
                      : row.unsettled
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
      <RecentSends sends={automation.sends} />
    </>
  );
}

type Automation = Awaited<ReturnType<typeof getAutomation>>;

const when = (instant: string | null) =>
  instant ? formatInstant(new Date(instant)) : "Not yet";

function CompanyLink({ id, name }: { id: string; name: string }) {
  return (
    <Link
      href={`/admin/reports/${id}`}
      className="wrap-anywhere underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
    >
      {name}
    </Link>
  );
}

function Automation({ automation }: { automation: Automation }) {
  const missing = [
    emailSettings(process.env) ? null : "email isn't set up",
    (process.env.CRON_SECRET?.trim().length ?? 0) >= 16 ? null : "CRON_SECRET isn't set",
  ].filter(Boolean);
  return (
    <section aria-labelledby="automation" className="mb-8 grid gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="automation" className="text-section font-semibold">
          Automatic delivery: {automation.enabled ? "on" : "off"}
        </h2>
        <AutomationSwitch enabled={automation.enabled} />
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        <div>
          <dt className="text-xs text-muted-foreground">Next scheduled run</dt>
          <dd>{formatInstant(automation.nextRun)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Last run</dt>
          <dd>{when(automation.lastRun)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Last run without errors</dt>
          <dd>{when(automation.lastGoodRun)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Last run with a failure</dt>
          <dd>{automation.lastBadRun ? when(automation.lastBadRun) : "None recently"}</dd>
        </div>
      </dl>
      {missing.length ? (
        <p className="text-warning-foreground">
          Scheduled runs can&apos;t send from this server: {missing.join(" and ")}.
        </p>
      ) : null}
      {automation.changed ? (
        <p className="text-xs text-muted-foreground wrap-anywhere">
          Last changed by {automation.changed.by}, {when(automation.changed.at)}.
        </p>
      ) : null}
      {automation.results.length ? (
        <div>
          <h3 className="mb-1 font-medium">What the last run did</h3>
          <ul className="divide-y border-t">
            {automation.results.map((result, index) => (
              <li key={index} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <CompanyLink id={result.company_id} name={result.name} />
                <StatusMark status={OUTCOMES[result.outcome as keyof typeof OUTCOMES]} />
                <span className="text-xs text-muted-foreground wrap-anywhere">{result.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

const tooOld = (createdAt: string) => Date.now() - Date.parse(createdAt) > 23 * 60 * 60 * 1000;

function RecentSends({ sends }: { sends: Automation["sends"] }) {
  if (!sends.length) return null;
  return (
    <section aria-labelledby="recent" className="mt-8">
      <h2 id="recent" className="mb-2 text-section font-semibold">
        Recent reports
      </h2>
      <DataTable
        label="Recent reports"
        rows={sends}
        rowKey={(send) => send.id}
        columns={[
          {
            key: "company",
            header: "Customer",
            cell: (send) => <CompanyLink id={send.company_id} name={send.name} />,
          },
          {
            key: "report",
            header: "Report",
            cell: (send) => reportName(send.number === 3 ? "top-up" : (send.number as 1 | 2)),
          },
          {
            key: "prepared",
            header: "Prepared",
            className: "compact:hidden",
            cell: (send) => formatDay(dayOf(new Date(send.created_at))),
          },
          {
            key: "sent",
            header: "Sent",
            cell: (send) => (send.sent_at ? formatDay(dayOf(new Date(send.sent_at))) : "Not sent"),
          },
          {
            key: "status",
            header: "Delivery",
            cell: (send) => (
              <>
                <StatusMark
                  status={
                    send.status === "failed"
                      ? { label: "Failed", shape: "solid", tone: "error" }
                      : send.status === "sending"
                        ? {
                            // Past the day of duplicate protection, only a person can finish it.
                            label: tooOld(send.created_at)
                              ? "Unconfirmed: settle by hand"
                              : "Send unconfirmed",
                            shape: "solid",
                            tone: "warning",
                          }
                        : DELIVERY[send.delivery]
                  }
                />
                {send.status !== "sent" && send.last_error ? (
                  <span className="block text-xs text-muted-foreground wrap-anywhere">
                    {send.last_error}
                  </span>
                ) : null}
              </>
            ),
          },
        ]}
      />
    </section>
  );
}
