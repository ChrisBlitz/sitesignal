import type { ReactNode } from "react";
import { Eyebrow } from "@/components/layout/eyebrow";

export function PageHeader({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="mb-6 flex items-start justify-between gap-4 phone:flex-col">
      <div className="min-w-0">
        <Eyebrow />
        <h1 className="text-title font-semibold">{title}</h1>
        {children ? (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
            {children}
          </div>
        ) : null}
      </div>
      {action}
    </header>
  );
}

/** A bordered strip of headline numbers. The grid gap draws the dividers. */
export function StatStrip({
  stats,
}: {
  stats: { label: string; value: number; note?: string }[];
}) {
  return (
    <dl
      className="grid gap-px overflow-hidden rounded-lg border bg-border phone:grid-cols-2!"
      style={{ gridTemplateColumns: `repeat(${Math.min(stats.length, 6)}, minmax(0, 1fr))` }}
    >
      {stats.map((stat) => (
        <div key={stat.label} className="bg-background p-4">
          <dt className="text-xs text-muted-foreground">{stat.label}</dt>
          <dd className="mt-1 font-mono text-2xl">{stat.value}</dd>
          {stat.note ? <dd className="text-xs text-muted-foreground">{stat.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

export function SampleDataBanner() {
  return (
    <p className="border-b bg-surface px-8 py-1.5 text-xs text-muted-on-tint phone:px-4">
      Sample data. Every business, person, address and permit shown here is fictional.
    </p>
  );
}
