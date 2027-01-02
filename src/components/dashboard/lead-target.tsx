import { GuaranteeMeter } from "@/components/slot-meter";
import { GUARANTEED_LEADS, TARGET_LEADS } from "@/lib/billing/plan";

export function LeadTarget({ delivered }: { delivered: number }) {
  const short = GUARANTEED_LEADS - delivered;
  return (
    <section aria-label="Monthly guarantee" className="grid gap-3 rounded-lg border p-4">
      <h2 className="text-section font-semibold">
        {delivered} of {GUARANTEED_LEADS} guaranteed leads delivered
      </h2>
      <GuaranteeMeter delivered={delivered} size="md" />
      <p className="text-xs text-muted-foreground">
        {short > 0
          ? `${short} more to meet this period's guarantee, or it is refunded.`
          : "Monthly guarantee: met for this period."}{" "}
        Target: {TARGET_LEADS}, not guaranteed.
      </p>
    </section>
  );
}
