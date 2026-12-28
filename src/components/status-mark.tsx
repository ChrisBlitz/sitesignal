import { cn } from "cn";
import type { MarkStyle, MarkTone } from "@/lib/ui/statuses";

const TONE: Record<MarkTone, string> = {
  neutral: "text-muted-foreground",
  navy: "text-navy",
  teal: "text-progress",
  success: "text-success",
  warning: "text-warning",
  error: "text-error",
};

const LABEL_TONE: Partial<Record<MarkTone, string>> = { success: "font-medium text-success" };

/** A small square whose shape and color name a status. The label is always shown. */
export function StatusMark({ status, className }: { status: MarkStyle; className?: string }) {
  const { shape, tone, label } = status;
  return (
    <span className={cn("inline-flex items-center gap-2 whitespace-nowrap", className)}>
      <span
        aria-hidden="true"
        data-shape={shape}
        className={cn(
          "size-2 shrink-0 rounded-[1px] border-[1.5px] border-current",
          TONE[tone],
          shape === "solid" && "bg-current",
          shape === "half" && "bg-linear-to-r from-current from-50% to-transparent to-50%",
          shape === "dashed" && "border-dashed",
        )}
      />
      <span className={cn(shape === "dashed" && "text-muted-foreground", LABEL_TONE[tone])}>
        {label}
      </span>
    </span>
  );
}
