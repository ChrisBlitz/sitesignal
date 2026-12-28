import type { ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-muted-foreground/60 px-6 py-10 text-center">
      <p className="text-section font-semibold">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-muted-foreground">{children}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-lg border border-error/30 bg-error-surface p-4 phone:flex-wrap"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <p className="text-section font-semibold">{title}</p>
        <p>{children}</p>
      </div>
      {action}
    </div>
  );
}

export function TableSkeleton({ rows = 6, label }: { rows?: number; label: string }) {
  return (
    <div role="status" className="rounded-lg border">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden="true" className="flex gap-12 border-t p-4 first:border-t-0">
          <Skeleton className="h-2.5 flex-[2]" />
          <Skeleton className="h-2.5 flex-1" />
          <Skeleton className="h-2.5 flex-1 phone:hidden" />
          <Skeleton className="h-2.5 flex-1 compact:hidden" />
        </div>
      ))}
    </div>
  );
}
