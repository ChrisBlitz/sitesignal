import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { DataTable } from "@/components/data-table";
import { PageHeader, StatStrip } from "@/components/page";
import { formatDay, formatInstant } from "@/lib/dates";
import { PROVIDERS, type Provider } from "@/lib/enrichment/grade";
import { requireAdmin } from "@/lib/permissions";
import { loadOperations, type Opportunity } from "@/lib/pipeline/operations";
import { LATE_AFTER_MS, nextPipelineRun, STAGES, type Stage } from "@/lib/pipeline/schedule";
import { createClient } from "@/lib/supabase/server";
import { MatchingSwitch } from "./switch";

export const metadata: Metadata = { title: "Operations" };

const SHOWN = 10;
const link = "text-primary underline underline-offset-2 phone:inline-flex phone:min-h-11 phone:items-center";
const OUTCOME = { ok: "Done", failed: "Failed", skipped: "Skipped" } as const;

const when = (value: string | undefined) => (value ? formatInstant(new Date(value)) : "Never");

function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="text-section font-semibold">
        {title}
      </h2>
      {note ? <p className="mb-2 text-muted-foreground">{note}</p> : null}
      {children}
    </section>
  );
}

function Opportunities({ rows, label, empty }: { rows: Opportunity[]; label: string; empty: string }) {
  if (!rows.length) return <p>{empty}</p>;
  return (
    <>
      <DataTable
        label={label}
        rows={rows.slice(0, SHOWN)}
        rowKey={(row) => row.permitId}
        columns={[
          {
            key: "permit",
            header: "Permit and address",
            cell: (row) => (
              <div className="min-w-0">
                <Link href={`/admin/auto-research/${row.permitId}`} className={`${link} wrap-anywhere`}>
                  {row.address}, {row.city}
                </Link>
                <p className="font-mono text-xs font-normal text-muted-foreground">{row.permitNumber}</p>
              </div>
            ),
          },
          {
            key: "business",
            header: "Business",
            cell: (row) => <span className="wrap-anywhere">{row.businessName || "Unknown"}</span>,
          },
          {
            key: "phone",
            header: "Published phone",
            cell: (row) => <span className="whitespace-nowrap">{row.phone || "None found"}</span>,
          },
          { key: "why", header: "Why", cell: (row) => <p className="max-w-md text-xs">{row.why}</p> },
        ]}
      />
      {rows.length > SHOWN ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {SHOWN} of {rows.length} shown. The rest are on <Link href="/admin/auto-research" className={link}>Auto research</Link>.
        </p>
      ) : null}
    </>
  );
}

export default async function OperationsPage() {
  await requireAdmin();
  const now = new Date();
  const data = await loadOperations(await createClient(), now);
  const { counts, runs, lastOk, matching } = data;
  const lastScheduled = runs.find((run) => run.trigger === "schedule");
  const late = !lastScheduled || now.getTime() - Date.parse(lastScheduled.started_at) > LATE_AFTER_MS;
  // The newest outcome of each stage says whether something is wrong now.
  const newest = new Map<string, { outcome: string; detail: string; at: string }>();
  for (const step of runs.flatMap((run) => run.steps).toSorted((a, b) => b.id - a.id)) {
    if (!newest.has(step.stage)) newest.set(step.stage, step);
  }
  const failing = [...newest].filter(([, step]) => step.outcome === "failed");
  const calls = data.rows.filter((row) => row.decision === "call");
  const decisions = data.rows.filter((row) => row.decision === "exception");

  return (
    <>
      <PageHeader title="Operations" action={<MatchingSwitch enabled={matching.auto_matching} />}>
        Automatic matching is{" "}
        {matching.auto_matching ? "on" : "off"}.
      </PageHeader>

      {failing.length ? (
        <div role="alert" className="mb-4 rounded-md border border-error/30 bg-error-surface px-3 py-2">
          <p className="font-medium">A stage failed on its last run.</p>
          {failing.map(([stage, step]) => (
            <p key={stage} className="wrap-anywhere">
              {STAGES[stage as Stage]}, {when(step.at)}: {step.detail}
            </p>
          ))}
        </div>
      ) : null}
      {late ? (
        <p role="status" className="mb-4 rounded-md border bg-surface px-3 py-2">
          The schedule has not run in the last day and a half. Nothing runs by itself until it is set up: see
          “Run the pipeline” in the project’s README.
        </p>
      ) : null}

      <dl className="grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Last permit collection", when(lastOk.collect)],
          ["Last research run", when(data.research.run?.started_at)],
          ["Last customer matching", when(lastOk.match)],
          ["Next scheduled run", late ? "Not scheduled" : formatInstant(nextPipelineRun(now))],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      <Section id="funnel" title="From permit to report">
        <div className="space-y-2">
          <StatStrip
            stats={[
              { label: "Permits held", value: counts.permits },
              { label: "Opportunities", value: counts.permits - counts.rejected },
              { label: "Businesses identified", value: counts.identified },
              { label: "Published phones", value: counts.contacts, note: "Not verified" },
              { label: "Qualified leads", value: counts.qualified },
            ]}
          />
          <StatStrip
            stats={[
              { label: "Rejected automatically", value: counts.rejected },
              { label: "Ready for a call", value: counts.call },
              { label: "Need a decision", value: counts.exception },
              { label: "Customer assignments", value: data.assignments },
              { label: "Reports delivered", value: data.reportsSent },
            ]}
          />
        </div>
      </Section>

      <Section
        id="months"
        title="Loudoun supply by month"
        note="Locations by the month their permit was issued. Only “Qualified” counts toward the guarantee."
      >
        {data.months.length ? (
          <DataTable
            label="Loudoun supply by month"
            rows={data.months}
            rowKey={(row) => row.month}
            columns={[
              { key: "month", header: "Month", cell: (row) => row.month },
              { key: "locations", header: "Locations", align: "right", cell: (row) => row.locations },
              { key: "relevant", header: "Not rejected", align: "right", cell: (row) => row.relevant },
              { key: "identified", header: "Business named", align: "right", cell: (row) => row.identified },
              { key: "identity", header: "Identity supported", align: "right", cell: (row) => row.identity },
              { key: "occupancy", header: "Occupancy supported", align: "right", cell: (row) => row.occupancy },
              { key: "contact", header: "Contact found", align: "right", cell: (row) => row.contact },
              { key: "call", header: "Worth a call", align: "right", cell: (row) => row.call },
              { key: "qualified", header: "Qualified", align: "right", cell: (row) => row.qualified },
            ]}
          />
        ) : (
          <p>No permits yet.</p>
        )}
      </Section>

      <Section
        id="calls"
        title={`Ready for a phone call (${calls.length})`}
        note="These have a business and a published contact. A lead is qualified only after a call or a reply confirms the contact and you approve it."
      >
        <Opportunities rows={calls} label="Ready for a phone call" empty="Nothing is waiting for a call." />
      </Section>

      <Section id="decisions" title={`Need a decision (${decisions.length})`}>
        <Opportunities rows={decisions} label="Need a decision" empty="Nothing needs a decision." />
      </Section>

      <Section id="exceptions" title="Other exceptions">
        <ul className="list-disc pl-5">
          <li>
            {data.countyChanges} county {data.countyChanges === 1 ? "change" : "changes"} to review.{" "}
            <Link href="/admin/permits/imports" className={link}>
              Open imports
            </Link>
          </li>
          <li>
            {data.conflicts.length} {data.conflicts.length === 1 ? "lead has" : "leads have"} more eligible
            companies than open spots.
          </li>
          {data.conflicts.map((item) => (
            <li key={item.lead_id}>
              <Link href={`/admin/matching?lead=${item.lead_id}`} className={link}>
                {item.business_name}: choose {item.spots} of {item.eligible}
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section
        id="supply"
        title="Lead supply by customer"
        note="Delivered in the current billing period. Six is the guarantee and ten the target."
      >
        {data.supply.length ? (
          <DataTable
            label="Lead supply by customer"
            rows={data.supply}
            rowKey={(row) => row.company_id}
            columns={[
              {
                key: "name",
                header: "Customer",
                cell: (row) => (
                  <Link href={`/admin/reports/${row.company_id}`} className={`${link} wrap-anywhere`}>
                    {row.name}
                  </Link>
                ),
              },
              {
                key: "period",
                header: "Period",
                cell: (row) => (row.period ? `${formatDay(row.period.startsOn)} to ${formatDay(row.period.nextStartsOn)}` : "None"),
              },
              { key: "delivered", header: "Delivered", align: "right", cell: (row) => row.delivered_leads },
              { key: "ready", header: "Ready to send", align: "right", cell: (row) => row.ready_leads },
              { key: "short", header: "Short of six", align: "right", cell: (row) => Math.max(0, 6 - row.delivered_leads) },
            ]}
          />
        ) : (
          <p>No customer has an active subscription.</p>
        )}
      </Section>

      <Section id="sources" title="Data sources">
        <ul className="list-disc pl-5">
          <li>Loudoun County map service, last collected: {when(lastOk.collect)}.</li>
          {data.research.sources.map((source) => (
            <li key={source.id}>
              {PROVIDERS[source.provider as Provider]}: release {source.release}, {source.record_count} listings,
              loaded {source.loaded_at.slice(0, 10)}.
            </li>
          ))}
          {data.research.sources.length ? null : <li>No business listings are loaded.</li>}
        </ul>
      </Section>

      <Section id="runs" title="Recent runs">
        {runs.length ? (
          <DataTable
            label="Recent runs"
            rows={runs}
            rowKey={(run) => run.id}
            columns={[
              { key: "at", header: "Started", cell: (run) => when(run.started_at) },
              { key: "how", header: "Started by", cell: (run) => (run.trigger === "schedule" ? "Schedule" : "Hand") },
              {
                key: "steps",
                header: "Stages",
                cell: (run) => (
                  <ul className="text-xs">
                    {run.steps
                      .toSorted((a, b) => a.id - b.id)
                      .map((step) => (
                        <li key={step.id} className="wrap-anywhere">
                          {STAGES[step.stage as Stage]}: {OUTCOME[step.outcome as keyof typeof OUTCOME]}
                          {step.attempts > 1 ? ` after ${step.attempts} attempts` : ""}
                          {step.detail ? `. ${step.detail}` : ""}
                        </li>
                      ))}
                    {run.finished_at ? null : <li>Not finished.</li>}
                  </ul>
                ),
              },
            ]}
          />
        ) : (
          <p>The pipeline has not run yet.</p>
        )}
      </Section>

      <Section id="costs" title="Operating costs">
        <details>
<summary className="cursor-pointer text-primary phone:flex phone:min-h-11 phone:items-center">Running costs</summary>
<p>
          Pipeline time this month: {data.minutesThisMonth} {data.minutesThisMonth === 1 ? "minute" : "minutes"} of
          about 2,000 free on GitHub. The data sources cost nothing.
        </p>
</details>
        <details>
<summary className="cursor-pointer text-primary phone:flex phone:min-h-11 phone:items-center">Hosting</summary>
<p className="text-muted-foreground">
          Hosting is billed by Vercel and Supabase and is not measured here. Selling a subscription needs their paid
          plans, roughly $45 a month together. Check current prices.
        </p>
</details>
      </Section>
    </>
  );
}
