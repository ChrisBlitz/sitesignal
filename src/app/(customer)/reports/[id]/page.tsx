import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { z } from "zod";
import { EvidenceMark } from "@/components/evidence-mark";
import { BRAND_NAME } from "@/lib/brand";
import type { SentLead } from "@/lib/customer-leads/sent-lead";
import { BUSINESS_TYPES, PROJECT_TYPES, type BusinessType, type ProjectType } from "@/lib/domain";
import { requireCustomer } from "@/lib/permissions";
import { dateOf, formatRange, getMyReport } from "@/lib/reports/customer";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Report" };

function Details({ lead }: { lead: SentLead }) {
  const opening = lead.details.openingWindow;
  const person = lead.details.decisionMaker?.value;
  const checked = lead.contacts.flatMap((c) => c.checkedAt ?? []).sort()[0];
  return (
    <div className="grid content-start gap-0.5 text-sm wrap-anywhere">
      <p className="font-medium">Ask for: {lead.askForTitle}</p>
      {person ? <p>{person}</p> : null}
      {lead.contacts.map((contact) => (
        <p key={contact.type}>{contact.value}</p>
      ))}
      {checked ? <EvidenceMark
          evidence={{ kind: "verified", on: dateOf(checked), label: "Verified" }}
        /> : null}
      <p className="font-mono text-xs text-muted-foreground">{lead.permitNumber}</p>
      {opening?.value ? (
        <p className="text-xs">
          Estimated opening{" "}
          <span
            className={
              opening.source === "estimate"
                ? "border-b border-dashed border-muted-foreground"
                : undefined
            }
          >
            {opening.value}
          </span>
        </p>
      ) : null}
    </div>
  );
}

export default async function ReportPage({ params }: PageProps<"/reports/[id]">) {
  const viewer = await requireCustomer();
  const { id } = await params;
  // An id from the list, or the key in the email's link. Only this company's reports are searched.
  const report = z.union([z.uuid(), z.string().regex(/^[0-9a-f]{32}$/)]).safeParse(id).success
    ? await getMyReport(id)
    : null;
  if (!report) notFound();

  return (
    <div className="max-w-3xl">
      <div className="mb-3 flex items-center justify-between gap-3 print:hidden phone:flex-wrap">
        <Link
          href="/reports"
          className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline phone:min-h-11"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          All reports
        </Link>
        <PrintButton />
      </div>

      <article className="rounded-lg border p-8 print:border-0 print:p-0 phone:p-4">
        <header className="flex justify-between gap-4 phone:flex-col">
          <div>
            <h1 className="text-title font-semibold">{report.name}</h1>
            <p className="text-muted-foreground">
              Prepared for {viewer.company.name} · {formatRange(report.startsOn, report.lastDay)}
            </p>
            <p className="text-muted-foreground">
              Leads counted in this billing period: {report.periodLeads}
            </p>
          </div>
          <div className="text-right text-xs text-muted-foreground phone:text-left">
            <p className="font-semibold text-foreground">{BRAND_NAME}</p>
            <p>Prepared {dateOf(report.preparedAt)}</p>
            <p>Delivered {dateOf(report.sentAt)}</p>
          </div>
        </header>

        {report.emailProblem ? (
          <p className="mt-4 text-warning-foreground print:hidden">
            The email for this report didn&apos;t reach you. The report is all here.
          </p>
        ) : null}

        {report.intro ? (
          <p className="mt-5 text-section whitespace-pre-line wrap-anywhere">{report.intro}</p>
        ) : null}

        <ol className="mt-6 border-t">
          {report.leads.map((item, index) => {
            const { lead } = item;
            return (
              <li
                key={item.id}
                className="grid break-inside-avoid grid-cols-[2rem_minmax(0,1fr)_14rem] gap-x-3 border-b py-5 phone:grid-cols-[1.5rem_minmax(0,1fr)]"
              >
                <span aria-hidden="true" className="text-muted-foreground">
                  {index + 1}
                </span>
                <div className="grid min-w-0 content-start gap-1 wrap-anywhere">
                  <h2 className="text-section font-semibold">{lead.businessName}</h2>
                  <p className="text-xs text-muted-foreground">
                    {BUSINESS_TYPES[lead.businessType as BusinessType]} ·{" "}
                    {PROJECT_TYPES[lead.projectType as ProjectType]} · {lead.address}, {lead.city}
                  </p>
                  {item.incorrect ? (
                    <p className="text-sm text-destructive">
                      Incorrect. It no longer counts toward your guarantee.
                    </p>
                  ) : item.disputed ? (
                    <p className="text-sm text-muted-foreground">
                      Dispute confirmed. It no longer counts toward your guarantee.
                    </p>
                  ) : null}
                  <p>{lead.reason}</p>
                  {lead.evidenceDetail ? (
                    <p className="text-xs text-muted-foreground">Based on: {lead.evidenceDetail}</p>
                  ) : null}
                  <Link
                    href={`/leads/${item.id}`}
                    className="justify-self-start text-primary underline-offset-2 hover:underline print:hidden phone:inline-flex phone:min-h-11 phone:items-center"
                  >
                    Open lead
                  </Link>
                </div>
                <div className="phone:col-start-2 phone:mt-2">
                  <Details lead={lead} />
                </div>
              </li>
            );
          })}
        </ol>

        <p className="mt-4 text-xs text-muted-foreground">
          These businesses are potential opportunities. None is confirmed to be looking for cleaning
          services. Contact details were verified by a researcher on the date shown. Dashed
          underlines are estimates. Source: public building permits.
        </p>
      </article>
    </div>
  );
}
