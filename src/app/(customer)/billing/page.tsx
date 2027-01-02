import type { Metadata } from "next";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import {
  FIRST_PERIOD_PRICE_CENTS,
  GUARANTEED_LEADS,
  STANDARD_PRICE_CENTS,
  TARGET_LEADS,
} from "@/lib/billing/plan";
import { myRefunds } from "@/lib/billing/refunds";
import { dollars, periodDays } from "@/lib/billing/summary";
import { dayOf, formatDay } from "@/lib/dates";
import { requireCustomer } from "@/lib/permissions";
import { formatRange, getMySubscription } from "@/lib/reports/customer";
import { cannotSubscribe, refreshOwnBilling } from "@/lib/stripe/checkout";
import { stripeSettings } from "@/lib/stripe/rules";
import { createClient } from "@/lib/supabase/server";
import {
  CUSTOMER_REFUND_STATUSES,
  PAYMENT_STATUSES,
  SUBSCRIPTION_STATUSES,
  type RefundStatus,
} from "@/lib/ui/statuses";
import { BillingButton } from "./billing-button";

export const metadata: Metadata = { title: "Billing" };

async function history() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("billing_periods")
    .select("id, starts_at, ends_at, plan_cents, charged_cents, refunded_cents, status")
    .order("starts_at", { ascending: false });
  if (error) throw new Error("Could not load your billing", { cause: error });
  return data;
}

type Period = Awaited<ReturnType<typeof history>>[number];

const payment = (period: Period) =>
  period.refunded_cents > 0
    ? PAYMENT_STATUSES.refunded
    : PAYMENT_STATUSES[period.status as "open" | "paid" | "void"];

function Refunds({ refunds }: { refunds: Awaited<ReturnType<typeof myRefunds>> }) {
  return (
    <section aria-labelledby="refunds" className="grid min-w-0 gap-2">
      <h2 id="refunds" className="text-section font-semibold">
        Guarantee refunds
      </h2>
      <DataTable
        label="Guarantee refunds"
        rows={refunds}
        rowKey={(row) => row.period_id}
        columns={[
          {
            key: "period",
            header: "Billing period",
            cell: (row) => {
              const days = periodDays(row.starts_at, row.ends_at);
              return formatRange(days.startsOn, days.lastDay);
            },
          },
          {
            key: "leads",
            header: "Leads delivered",
            // Not recorded for a refund made directly in Stripe.
            cell: (row) => (row.delivered === null ? "Not recorded" : row.delivered),
          },
          {
            key: "amount",
            header: "Amount",
            align: "right",
            cell: (row) => dollars(row.amount_cents),
          },
          {
            key: "status",
            header: "Status",
            cell: (row) => (
              <StatusMark status={CUSTOMER_REFUND_STATUSES[row.status as RefundStatus]} />
            ),
          },
          {
            key: "date",
            header: "Updated",
            cell: (row) => formatDay(dayOf(new Date(row.updated_at))),
          },
        ]}
      />
    </section>
  );
}

function Guarantee() {
  return (
    <aside aria-label="The six-lead guarantee" className="rounded-lg border bg-surface p-4">
      <h2 className="mb-2 text-section font-semibold">The six-lead guarantee</h2>
      <div className="grid gap-2 text-muted-on-tint">
        <p>
          You get at least {GUARANTEED_LEADS} qualified leads in every monthly billing period,
          counted across both reports.
        </p>
        <details>
<summary className="cursor-pointer text-primary phone:flex phone:min-h-11 phone:items-center">Refund details</summary>
<p>
          If we deliver fewer, we refund that period&apos;s full plan price:{" "}
          {dollars(FIRST_PERIOD_PRICE_CENTS)} for your first month,{" "}
          {dollars(STANDARD_PRICE_CENTS)} after that. Each period is judged on its own.
        </p>
</details>
        <p>We aim for {TARGET_LEADS} leads a month. That&apos;s a target, not part of the guarantee.</p>
      </div>
    </aside>
  );
}

export default async function BillingPage({ searchParams }: PageProps<"/billing">) {
  const viewer = await requireCustomer();
  const settings = stripeSettings(process.env);
  // Back from Stripe: don't wait for its notification.
  if (settings && (await searchParams).checkout === "done") {
    await refreshOwnBilling(viewer.company.id, settings).catch((error) =>
      console.error("Billing refresh failed", error),
    );
  }
  const [subscription, periods, refunds] = await Promise.all([
    getMySubscription(viewer.company.blocked),
    history(),
    myRefunds(),
  ]);
  const { access, period, renews, cancelDay, card } = subscription;
  const subscribed = subscription.live;
  const refusal = subscribed
    ? null
    : await cannotSubscribe(viewer.company.id, viewer.company.blocked);
  const introductory = !periods.some((p) => p.status === "paid");

  const facts: { label: string; value: string; note?: string }[] = subscribed
    ? [
        {
          label: "Current period",
          value: period ? formatRange(period.startsOn, period.lastDay) : "None",
        },
        { label: "Price", value: `${dollars(STANDARD_PRICE_CENTS)}/month` },
        cancelDay
          ? { label: "Ends", value: formatDay(cancelDay), note: "You won't be charged again." }
          : { label: "Next billing date", value: renews ? formatDay(renews) : "Not known" },
        {
          label: "Payment method",
          value: card ? `${card.brand.toUpperCase()} ${card.last4}` : "Not known",
          note: card ? `Expires ${card.expMonth}/${card.expYear}` : undefined,
        },
      ]
    : [];

  return (
    <>
      <PageHeader
        title="Billing"
        action={settings && periods.length ? <BillingButton action="manage" /> : null}
      >
        <StatusMark
          status={SUBSCRIPTION_STATUSES[viewer.company.blocked ? "on_hold" : access]}
        />
      </PageHeader>

      <div className="grid gap-6">
        {access === "grace" || access === "paused" ? (
          <p role="status" className="rounded-md border border-warning/40 px-3 py-2">
            Your last payment didn&apos;t go through. Update your card in Stripe.
            {access === "paused" ? " New leads and reports are paused until it's paid." : ""}
          </p>
        ) : null}

        {subscribed ? (
          <dl className="grid gap-px overflow-hidden rounded-lg border bg-border grid-cols-4 compact:grid-cols-2 phone:grid-cols-1">
            {facts.map((fact) => (
              <div key={fact.label} className="bg-background p-4">
                <dt className="text-xs text-muted-foreground">{fact.label}</dt>
                <dd className="text-section font-semibold">{fact.value}</dd>
                {fact.note ? <dd className="text-xs text-muted-foreground">{fact.note}</dd> : null}
              </div>
            ))}
          </dl>
        ) : (
          <section aria-label="Subscribe" className="grid gap-3 rounded-lg border p-4">
            <h2 className="text-section font-semibold">
              {introductory
                ? `${dollars(FIRST_PERIOD_PRICE_CENTS)} for your first month, then ${dollars(STANDARD_PRICE_CENTS)} a month`
                : `${dollars(STANDARD_PRICE_CENTS)} a month`}
            </h2>
            <p className="text-muted-foreground">Two reports a month. Cancel any time.</p>
            {refusal ? (
              <p>{refusal}</p>
            ) : settings ? (
              <BillingButton action="subscribe" />
            ) : (
              <p>Subscribing isn&apos;t open yet.</p>
            )}
          </section>
        )}

        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
          <section aria-labelledby="history" className="grid min-w-0 gap-2">
            <h2 id="history" className="text-section font-semibold">
              Billing history
            </h2>
            {periods.length ? (
              <DataTable
                label="Billing history"
                rows={periods}
                rowKey={(row: Period) => row.id}
                columns={[
                  {
                    key: "period",
                    header: "Billing period",
                    cell: (row) => {
                      const days = periodDays(row.starts_at, row.ends_at);
                      return formatRange(days.startsOn, days.lastDay);
                    },
                  },
                  {
                    key: "amount",
                    header: "Amount",
                    align: "right",
                    cell: (row) =>
                      dollars(row.status === "paid" ? row.charged_cents : row.plan_cents),
                  },
                  {
                    key: "status",
                    header: "Status",
                    cell: (row) => <StatusMark status={payment(row)} />,
                  },
                ]}
              />
            ) : (
              <EmptyState title="Nothing billed yet">
                Your payments are listed here once you subscribe.
              </EmptyState>
            )}
            {periods.length ? (
              <p className="text-xs text-muted-foreground">
                Receipts and invoices are in Stripe.
              </p>
            ) : null}
          </section>
          <Guarantee />
        </div>
        {refunds.length ? <Refunds refunds={refunds} /> : null}
      </div>
    </>
  );
}
