import { cn } from "cn";
import {
  countSlots,
  guaranteeSlots,
  GUARANTEED_LEADS,
  TARGET_LEADS,
  type SlotKind,
} from "@/lib/ui/slots";

const FILL: Record<SlotKind, string> = {
  guaranteed: "bg-progress",
  extra: "bg-navy",
  open: "border border-dashed border-muted-foreground/70",
};

const SIZE = {
  lg: "h-2.5 w-[50px] max-w-full",
  md: "h-2.5 w-6",
  sm: "h-2.5 w-[15px]",
};

type Size = keyof typeof SIZE;

function Slots({ kinds, size }: { kinds: SlotKind[]; size: Size }) {
  return kinds.map((kind, i) => (
    <span
      key={i}
      data-slot-kind={kind}
      className={cn("min-w-0 rounded-sm", SIZE[size], FILL[kind])}
    />
  ));
}

/** Six guaranteed slots, a divider, then four toward the target. */
export function GuaranteeMeter({
  delivered,
  size = "lg",
  label,
}: {
  delivered: number;
  size?: Size;
  /** What the count is, when it isn't all delivered yet. */
  label?: string;
}) {
  const { guaranteed, extra } = guaranteeSlots(delivered);
  return (
    <span
      role="img"
      aria-label={`${label ?? `${delivered} leads delivered`}. Guaranteed: ${GUARANTEED_LEADS}. Target: ${TARGET_LEADS}, not guaranteed.`}
      className="flex min-w-0 max-w-full items-center gap-1"
    >
      <Slots kinds={guaranteed} size={size} />
      <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-muted-foreground" />
      <Slots kinds={extra} size={size} />
    </span>
  );
}

/** A plain row of slots, such as 2 of 3 company spots or 4 of 6 leads. */
export function SlotMeter({
  filled,
  total,
  label,
  size = "sm",
}: {
  filled: number;
  total: number;
  label: string;
  size?: Size;
}) {
  return (
    <span role="img" aria-label={label} className="inline-flex min-w-0 max-w-full items-center gap-1">
      <Slots kinds={countSlots(filled, total)} size={size} />
    </span>
  );
}
