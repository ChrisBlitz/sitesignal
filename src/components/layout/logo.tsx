import { cn } from "cn";
import { BRAND_NAME } from "@/lib/brand";

/** Redrawn from the design PDF: a floor-plan square with one corner still dashed. */
export function Logo({ compactHidesName = false }: { compactHidesName?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5 shrink-0" fill="none">
        <path d="M12 19H1V1h18v10" stroke="currentColor" strokeWidth="2" />
        <path
          d="M11.5 20v-7.500H20M14.5 15l1.800 1.800M18.500 17.500V20"
          className="stroke-logo-accent"
          strokeWidth="2"
        />
      </svg>
      <span
        className={cn(
          "text-section font-semibold",
          compactHidesName && "compact:sr-only phone:not-sr-only",
        )}
      >
        {BRAND_NAME}
      </span>
    </span>
  );
}
