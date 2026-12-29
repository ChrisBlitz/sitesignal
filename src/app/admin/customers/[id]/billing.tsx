import { StatusMark } from "@/components/status-mark";
import { dollars, periodDays } from "@/lib/billing/summary";
import { formatDay } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { PAYMENT_STATUSES } from "@/lib/ui/statuses";
import { RefreshBilling } from "./refresh-billing";

async function load(companyId: string) {
  const supabase = await createClient();
  const [periods, flags, subscription] = await Promise.all([
    supabase
      .from("billing_periods")
      .select("id, starts_at, ends_at, charged_cents, plan_cents, refunded_cents, status")
      .eq("company_id", companyId)
      .order("starts_at", { ascending: false }),
    supabase
      .from("billing_flags")
      .select("id, detail, ref")
      .eq("company_id", companyId)
      .order("id", { ascending: false }),
    supabase
      .from("company_subscriptions")
      .select("status, cancel_at")
      .eq("company_id", companyId)
      .maybeSingle(),
  ]);
  const failed = periods.error ?? flags.error ?? subscription.error;
  if (failed) throw new Error("Could not load billing", { cause: failed });
  return { periods: periods.data!, flags: flags.data!, subscription: subscription.data };
}

export async function Billing({ companyId }: { companyId: string }) {
  const { periods, flags, subscription } = await load(companyId);
  return (
    <section aria-labelledby="billing" className="mt-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id="billing" className="text-section font-semibold">
          Billing
        </h2>
        <RefreshBilling companyId={companyId} />
      </div>
      {flags.length ? (
        <ul className="mb-3 divide-y rounded-lg border border-warning/40">
          {flags.map((flag) => (
            <li key={flag.id} className="px-3 py-2 wrap-anywhere">
              {flag.detail} <span className="font-mono text-xs">{flag.ref}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {subscription?.cancel_at ? (
        <p className="mb-2">
          Renewal is stopped. Ends {formatDay(periodDays(subscription.cancel_at, subscription.cancel_at).startsOn)}.
        </p>
      ) : null}
      {periods.length ? (
        <ul className="divide-y rounded-lg border">
          {periods.map((period) => {
            const days = periodDays(period.starts_at, period.ends_at);
            const refunded = period.refunded_cents > 0;
            return (
              <li key={period.id} className="flex flex-wrap items-center gap-x-4 px-3 py-2">
                <span className="font-medium">
                  {formatDay(days.startsOn)} – {formatDay(days.lastDay)}
                </span>
                <span>
                  {dollars(period.status === "paid" ? period.charged_cents : period.plan_cents)}
                </span>
                {refunded ? <span>{dollars(period.refunded_cents)} refunded</span> : null}
                <StatusMark
                  status={
                    refunded
                      ? PAYMENT_STATUSES.refunded
                      : PAYMENT_STATUSES[period.status as "open" | "paid" | "void"]
                  }
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground">Nothing has been billed.</p>
      )}
    </section>
  );
}
