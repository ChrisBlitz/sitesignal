import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { GUARANTEED_LEADS } from "@/lib/billing/plan";
import { adminBilling } from "@/lib/billing/refunds";
import { dollars, periodDays } from "@/lib/billing/summary";
import { dayOf, formatDay } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { formatRange } from "@/lib/reports/customer";
import {
  REFUND_STATUSES,
  SUBSCRIPTION_STATUSES,
  type RefundStatus,
} from "@/lib/ui/statuses";
import { ApproveButton, RetryButton, SendButton, SettleButton } from "./refund-buttons";

export const metadata: Metadata = { title: "Billing" };

type Data = Awaited<ReturnType<typeof adminBilling>>;

const HOLDS: Record<string, string> = {
  company_gone: "The company's account no longer exists.",
  disputed: "The card payment is disputed.",
  partly_refunded: "Part of it was already refunded in Stripe.",
  undercharged: "Less than the plan price was charged.",
};

const range = (startsAt: string, endsAt: string) => {
  const days = periodDays(startsAt, endsAt);
  return formatRange(days.startsOn, days.lastDay);
};

const day = (instant: string) => formatDay(dayOf(new Date(instant)));

const Company = ({ id, name }: { id: string; name: string }) => (
  <Link
    href={`/admin/customers/${id}`}
    className="font-semibold text-primary underline underline-offset-2 wrap-anywhere phone:inline-flex phone:min-h-11 phone:items-center"
  >
    {name}
  </Link>
);

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-2">
      <h2 id={id} className="text-section font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Item({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="grid min-w-0 gap-0.5">{children}</div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </li>
  );
}

function Due({ rows }: { rows: Data["due"] }) {
  return (
    <ul aria-label="Refunds due" className="divide-y rounded-lg border">
      {rows.map((row) => {
        const period = range(row.starts_at, row.ends_at);
        return (
          <Item
            key={row.period_id}
            actions={
              row.hold ? (
                <SettleButton periodId={row.period_id} company={row.company_name} period={period} />
              ) : (
                <ApproveButton
                  periodId={row.period_id}
                  company={row.company_name}
                  amount={dollars(row.amount_cents)}
                  period={period}
                />
              )
            }
          >
            <Company id={row.company_id} name={row.company_name} />
            <span>
              {period}: {row.delivered} of {GUARANTEED_LEADS} leads,{" "}
              {dollars(row.amount_cents)}
            </span>
            {row.hold ? <span className="text-destructive">Held. {HOLDS[row.hold]}</span> : null}
          </Item>
        );
      })}
    </ul>
  );
}

function Unfinished({ rows }: { rows: Data["log"] }) {
  return (
    <ul aria-label="Refunds in progress" className="divide-y rounded-lg border">
      {rows.map((row) => {
        const period = range(row.starts_at, row.ends_at);
        const settle = (
          <SettleButton periodId={row.period_id} company={row.company_name} period={period} />
        );
        return (
          <Item
            key={row.period_id}
            actions={
              row.status === "failed" ? (
                <>
                  <RetryButton refundId={row.id} company={row.company_name} />
                  {settle}
                </>
              ) : row.status !== "approved" ? null : row.hold ? (
                settle
              ) : (
                <SendButton refundId={row.id} company={row.company_name} />
              )
            }
          >
            <Company id={row.company_id} name={row.company_name} />
            <span>
              {period}: {dollars(row.amount_cents)}, approved by {row.approved_by_email}
            </span>
            <StatusMark status={REFUND_STATUSES[row.status as RefundStatus]} />
            {row.failure_reason ? (
              <span className="text-destructive wrap-anywhere">{row.failure_reason}</span>
            ) : null}
            {row.status === "approved" && row.hold ? (
              <span className="text-destructive">Held. {HOLDS[row.hold]}</span>
            ) : null}
          </Item>
        );
      })}
    </ul>
  );
}

export default async function AdminBillingPage() {
  await requireAdmin();
  const { companies, due, log, flags } = await adminBilling();
  const unfinished = log.filter((row) => ["approved", "pending", "failed"].includes(row.status));
  const finished = log.filter((row) => !unfinished.includes(row));
  return (
    <>
      <PageHeader title="Billing">
        <span role="status">
          {due.length} {due.length === 1 ? "refund" : "refunds"} to review
        </span>
      </PageHeader>
      <div className="grid gap-8">
        <Section id="due" title="Refunds due">
          {due.length ? (
            <Due rows={due} />
          ) : (
            <EmptyState title="No refunds due">
              A paid period that ends with fewer than {GUARANTEED_LEADS} leads appears here.
            </EmptyState>
          )}
        </Section>

        {unfinished.length ? (
          <Section id="progress" title="In progress">
            <Unfinished rows={unfinished} />
          </Section>
        ) : null}

        <Section id="companies" title="Companies">
          {companies.length ? (
            <DataTable
              label="Companies"
              rows={companies}
              rowKey={(row) => row.company_id}
              columns={[
                {
                  key: "company",
                  header: "Company",
                  cell: (row) => <Company id={row.company_id} name={row.company_name} />,
                },
                {
                  key: "plan",
                  header: "Plan",
                  cell: (row) => (row.plan_cents ? dollars(row.plan_cents) : "None"),
                },
                {
                  key: "leads",
                  header: "Leads this period",
                  cell: (row) =>
                    row.starts_at ? `${row.delivered} of ${GUARANTEED_LEADS}` : "No period",
                },
                {
                  key: "payment",
                  header: "Payment",
                  cell: (row) => (
                    <StatusMark
                      status={
                        SUBSCRIPTION_STATUSES[
                          row.blocked ? "on_hold" : (row.access as keyof typeof SUBSCRIPTION_STATUSES)
                        ]
                      }
                    />
                  ),
                },
                {
                  key: "next",
                  header: "Next invoice",
                  cell: (row) =>
                    row.cancel_at || !row.ends_at ? "None" : day(row.ends_at),
                },
              ]}
            />
          ) : (
            <EmptyState title="No subscriptions yet">
              Companies appear here once they subscribe.
            </EmptyState>
          )}
        </Section>

        <Section id="log" title="Refund log">
          {finished.length ? (
            <ul aria-label="Refund log" className="divide-y rounded-lg border">
              {finished.map((row) => (
                <li key={row.period_id} className="grid gap-0.5 p-4">
                  <Company id={row.company_id} name={row.company_name} />
                  <span>
                    {range(row.starts_at, row.ends_at)}: {dollars(row.amount_cents)},{" "}
                    {day(row.updated_at)}
                  </span>
                  <StatusMark status={REFUND_STATUSES[row.status as RefundStatus]} />
                  {row.status === "settled" ? (
                    <span className="wrap-anywhere">
                      {row.note} (reference {row.reference}, {row.approved_by_email})
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No refunds yet">Refunds you send or close are kept here.</EmptyState>
          )}
        </Section>

        {flags.length ? (
          <Section id="flags" title="Billing flags">
            <ul aria-label="Billing flags" className="divide-y rounded-lg border">
              {flags.map((flag) => (
                <li key={flag.id} className="grid gap-0.5 p-4 wrap-anywhere">
                  <Link
                    href={`/admin/customers/${flag.company_id}`}
                    className="text-primary underline underline-offset-2"
                  >
                    Open the company
                  </Link>
                  <span>
                    {flag.detail} <span className="font-mono text-xs">{flag.ref}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
    </>
  );
}
