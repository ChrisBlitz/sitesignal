import { cn } from "cn";

export interface Metric {
  label: string;
  value: string | number;
  note: string;
  accent?: boolean;
}

export function MetricCards({ metrics }: { metrics: Metric[] }) {
  return (
    <dl className="grid grid-cols-4 gap-3 compact:grid-cols-2">
      {metrics.map((metric) => (
        <div key={metric.label} className="rounded-lg border p-4">
          <dt className="text-xs text-muted-foreground">{metric.label}</dt>
          <dd className={cn("mt-2 font-mono text-[26px] leading-8", metric.accent && "text-primary")}>
            {metric.value}
          </dd>
          <dd className="mt-1 text-xs text-muted-foreground">{metric.note}</dd>
        </div>
      ))}
    </dl>
  );
}
