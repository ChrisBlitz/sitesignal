import Link from "next/link";
import { StatusMark } from "@/components/status-mark";
import type { MarkStyle } from "@/lib/ui/statuses";

export function BillingBand({ period, status }: { period: string | null; status: MarkStyle }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
      <div>
        <p className="flex flex-wrap items-center gap-x-3 font-semibold">
          {period ? "Billing period" : "No current billing period"}
          <StatusMark status={status} />
        </p>
        {period ? <p className="text-xs text-muted-foreground">{period}</p> : null}
      </div>
      <Link href="/billing" className="inline-flex items-center font-semibold text-primary hover:underline phone:min-h-11">
        View billing →
      </Link>
    </div>
  );
}
