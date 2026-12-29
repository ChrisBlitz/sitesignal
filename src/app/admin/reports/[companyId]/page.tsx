import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { z } from "zod";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { GuaranteeMeter } from "@/components/slot-meter";
import { StatusMark } from "@/components/status-mark";
import { EmptyState } from "@/components/states";
import { GUARANTEED_LEADS, TARGET_LEADS } from "@/lib/billing/plan";
import { reportDueDays } from "@/lib/billing/periods";
import { dayOf, formatDay, formatInstant } from "@/lib/dates";
import { BUSINESS_TYPES, type BusinessType } from "@/lib/domain";
import { ineligibilityText } from "@/lib/matching/eligibility";
import { requireAdmin } from "@/lib/permissions";
import { DELIVERY } from "@/lib/reports/delivery";
import { reportName } from "@/lib/reports/due";
import { renderReportEmail, reportLink } from "@/lib/reports/email";
import { OUTCOMES } from "@/lib/reports/outcomes";
import { getCompanyAutomation, getReport } from "@/lib/reports/queries";
import { notAllowed } from "@/lib/reports/sending";
import { emailSettings, mayEmail } from "@/lib/resend/rules";
import { AllowRetryButton, PauseButton } from "../automation";
import { IntroForm } from "./intro-form";
import { OpenSend, SendPanel } from "./send-panel";

export const metadata: Metadata = { title: "Report" };

type Report = NonNullable<Awaited<ReturnType<typeof getReport>>>;

export default async function ReportPage({ params }: PageProps<"/admin/reports/[companyId]">) {
  await requireAdmin();
  const { companyId } = await params;
  const known = z.uuid().safeParse(companyId).success;
  const report = known ? await getReport(companyId) : null;
  if (!report) notFound();
  const automation = await getCompanyAutomation(companyId);
  const { company, due, ready, held, receiving, open, history } = report;
  // Nothing is prepared for a company that isn't receiving, or owed, a report.
  const sendable = !open && receiving && due && ready.length > 0;
  // While a send is unsettled, what it holds is shown instead of the next report.
  const email = open
    ? { subject: open.subject, html: open.html, text: open.body_text }
    : sendable
      ? renderReportEmail({
          recipientName: report.recipientName,
          intro: report.intro || null,
          leads: ready.map((item) => item.lead),
          link: reportLink(process.env.NEXT_PUBLIC_APP_URL, report.fingerprint),
        })
      : null;
  const to = open ? open.recipient_email : report.recipientEmail;
  const settings = emailSettings(process.env);
  const blocked = !settings
    ? "Sending is off: email isn't set up on this server."
    : mayEmail(settings, report.recipientEmail)
      ? null
      : notAllowed(report.recipientEmail);

  return (
    <div className="max-w-6xl">
      <Link
        href="/admin/reports"
        className="mb-3 inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline phone:min-h-11"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        All reports
      </Link>
      <PageHeader title={company.name}>
        {due ? (
          <>
            <span>{reportName(due.number)}</span>
            <span>
              Period {formatDay(due.period.startsOn)} to {formatDay(due.period.lastDay)}
            </span>
            <span className={due.overdue ? "text-destructive" : undefined}>
              {due.overdue ? "Overdue since" : "Due"} {formatDay(due.due)}
            </span>
          </>
        ) : (
          <span>No report is due</span>
        )}
      </PageHeader>

      <Automatic companyId={companyId} automation={automation} />

      <div className="grid items-start gap-8 xl:grid-cols-2">
        <div className="grid min-w-0 gap-6">
          {open ? (
            <section
              aria-labelledby="unconfirmed"
              className="grid gap-2 rounded-lg border border-warning/40 p-4"
            >
              <h2 id="unconfirmed" className="text-section font-semibold">
                A send is unconfirmed
              </h2>
              <p>
                {open.lead_count} {open.lead_count === 1 ? "lead" : "leads"} to{" "}
                <span className="wrap-anywhere">{open.recipient_email}</span>, started{" "}
                {formatInstant(new Date(open.created_at))}. They are held until this is settled.
              </p>
              {open.last_error ? (
                <p className="text-muted-foreground wrap-anywhere">{open.last_error}</p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Trying again within a day can&apos;t deliver a second copy. After that, check the
                email service and settle it by hand.
              </p>
              <OpenSend sendId={open.id} accepted={report.accepted} />
            </section>
          ) : null}

          {/* While a send is unsettled, its leads aren't waiting and aren't counted yet. */}
          {open && !ready.length ? null : (
            <section aria-labelledby="assigned">
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h2 id="assigned" className="text-section font-semibold">
                  Assigned leads
                </h2>
                <p className="text-muted-foreground">
                  {ready.length} {ready.length === 1 ? "lead" : "leads"}
                </p>
              </div>
              {ready.length ? (
                <DataTable
                  label="Assigned leads"
                  rows={ready}
                  rowKey={(item) => item.assignmentId}
                  columns={[
                    {
                      key: "business",
                      header: "Business",
                      cell: (item) => <LeadLink leadId={item.leadId} name={item.lead.businessName} />,
                    },
                    {
                      key: "type",
                      header: "Type",
                      cell: (item) => BUSINESS_TYPES[item.lead.businessType as BusinessType],
                    },
                    { key: "ask", header: "Ask for", cell: (item) => item.lead.askForTitle },
                    { key: "location", header: "Location", cell: (item) => item.lead.city },
                  ]}
                />
              ) : (
                <EmptyState title="Nothing to send">
                  Assign leads to this company in <Link href="/admin/matching" className="text-primary underline">Matching</Link>.
                </EmptyState>
              )}
            </section>
          )}

          {held.length ? (
            <section aria-labelledby="held">
              <h2 id="held" className="mb-2 text-section font-semibold">
                Held back
              </h2>
              <ul className="divide-y rounded-lg border border-warning/40">
                {held.map((item) => (
                  <li key={item.assignmentId} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                    <LeadLink leadId={item.leadId} name={item.lead.businessName} />
                    <span className="text-warning-foreground">
                      {ineligibilityText(item.problem!, item.lead.businessType as BusinessType)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-muted-foreground">
                These stay assigned and are left out of the report.
              </p>
            </section>
          ) : null}

          {due && !open ? <Guarantee report={report} due={due} /> : null}

          {sendable ? (
            <IntroForm
              // Starts afresh after a send, which takes the introduction with it.
              key={history.length}
              companyId={company.company_id}
              version={report.version}
              intro={report.intro}
            />
          ) : null}
          <SendPanel
            companyId={company.company_id}
            ready={
              sendable
                ? { fingerprint: report.fingerprint, leads: ready.length, to: report.recipientEmail }
                : null
            }
            blocked={blocked}
          />
        </div>

        <section aria-labelledby="preview" className="min-w-0">
          <h2 id="preview" className="mb-2 text-section font-semibold">
            {open ? "Email in this send" : "Email preview"}
          </h2>
          {email ? (
            <div className="rounded-lg border">
              <dl className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-2 border-b bg-surface px-4 py-3">
                <dt className="text-muted-on-tint">To</dt>
                <dd className="wrap-anywhere">{to}</dd>
                <dt className="text-muted-on-tint">Subject</dt>
                <dd className="font-medium wrap-anywhere">{email.subject}</dd>
              </dl>
              {/* No scripts, forms or links can run from in here. */}
              <iframe
                title="Email as it will look"
                sandbox=""
                srcDoc={email.html}
                className="block h-[720px] w-full rounded-b-lg"
              />
              <details className="border-t px-4 py-2">
                <summary className="cursor-pointer phone:min-h-11 phone:content-center">
                  Plain text version
                </summary>
                <pre className="mt-2 font-sans whitespace-pre-wrap wrap-anywhere">{email.text}</pre>
              </details>
            </div>
          ) : (
            <EmptyState title="No email to preview">
              {!receiving
                ? "This company isn't receiving reports: it is blocked or has no active subscription."
                : !due
                  ? "This period's reports are done, or the first period hasn't started."
                  : "A report needs at least one lead that can be sent."}
            </EmptyState>
          )}
        </section>
      </div>

      {history.length ? <History sends={history} /> : null}
    </div>
  );
}

function History({ sends }: { sends: Report["history"] }) {
  return (
    <section aria-labelledby="history" className="mt-8">
      <h2 id="history" className="mb-2 text-section font-semibold">
        Sent reports
      </h2>
      <DataTable
        label="Sent reports"
        rows={sends}
        rowKey={(send) => send.id}
        columns={[
          {
            key: "report",
            header: "Report",
            cell: (send) => reportName(send.number === 3 ? "top-up" : (send.number as 1 | 2)),
          },
          {
            key: "period",
            header: "Period from",
            className: "compact:hidden",
            cell: (send) => formatDay(send.period_starts_on),
          },
          { key: "leads", header: "Leads", cell: (send) => `${send.lead_count} ${send.lead_count === 1 ? "lead" : "leads"}` },
          {
            key: "when",
            header: "Sent",
            cell: (send) => (
              <span className="whitespace-nowrap">
                {send.sent_at ? formatDay(dayOf(new Date(send.sent_at))) : "Not sent"}
              </span>
            ),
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
                      : DELIVERY[send.delivery]
                  }
                />
                {send.last_error || send.resolution_note ? (
                  <span className="block text-xs text-muted-foreground wrap-anywhere">
                    {send.last_error ?? `By hand, ${send.resolved_by_email}: ${send.resolution_note} Checked: ${send.resolution_evidence}`}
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

function LeadLink({ leadId, name }: { leadId: string; name: string }) {
  return (
    <Link
      href={`/admin/matching?lead=${leadId}`}
      className="wrap-anywhere underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
    >
      {name}
    </Link>
  );
}

function Guarantee({ report, due }: { report: Report; due: NonNullable<Report["due"]> }) {
  const sent = report.company.delivered_leads;
  const total = sent + report.ready.length;
  const short = Math.max(0, GUARANTEED_LEADS - total);
  const days = reportDueDays(due.period);
  return (
    <section aria-labelledby="guarantee" className="grid gap-3 rounded-lg border p-4">
      <h2 id="guarantee" className="text-section font-semibold">
        This period&apos;s guarantee: {total} of {GUARANTEED_LEADS}{" "}
        {report.ready.length ? "with this report" : "so far"}
      </h2>
      <GuaranteeMeter
        delivered={total}
        label={`${sent} leads sent and ${report.ready.length} in this report`}
      />
      <p className="text-xs text-muted-foreground">
        Guaranteed: {GUARANTEED_LEADS}. Target: {TARGET_LEADS}, not guaranteed. {sent} already sent,{" "}
        {report.ready.length} in this report.
      </p>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-t pt-3">
        {days.map((day, index) => (
          <div key={day} className="contents">
            <dt>
              Report {index + 1}
              {report.company.reports_sent > index ? ", sent" : ""}
            </dt>
            <dd className="text-right text-muted-foreground">Due {formatDay(day)}</dd>
          </div>
        ))}
      </dl>
      <p>
        {short
          ? `${short} more needed by ${formatDay(due.period.lastDay)}, counting every report this period.`
          : "This report meets the guarantee for this period."}{" "}
        If the period ends under {GUARANTEED_LEADS}, refund the full plan price to their card. Earlier
        refunds or discounts don&apos;t change that.
      </p>
    </section>
  );
}

function Automatic({
  companyId,
  automation: { pause, last },
}: {
  companyId: string;
  automation: Awaited<ReturnType<typeof getCompanyAutomation>>;
}) {
  return (
    <section
      aria-labelledby="automatic"
      className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
    >
      <div className="grid min-w-0 gap-1">
        <h2 id="automatic" className="text-section font-semibold">
          Automatic delivery{pause ? " is paused for this customer" : ""}
        </h2>
        {pause ? (
          <p className="text-muted-foreground wrap-anywhere">
            {pause.reason} ({pause.paused_by_email}, {formatInstant(new Date(pause.at))})
          </p>
        ) : null}
        {last ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusMark status={OUTCOMES[last.outcome as keyof typeof OUTCOMES]} />
            <span className="text-xs text-muted-foreground wrap-anywhere">
              {formatInstant(new Date(last.at))}. {last.detail}
            </span>
          </p>
        ) : (
          <p className="text-muted-foreground">No scheduled run has had anything to say yet.</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {last?.outcome === "gave_up" ? <AllowRetryButton companyId={companyId} /> : null}
        <PauseButton companyId={companyId} paused={Boolean(pause)} />
      </div>
    </section>
  );
}
