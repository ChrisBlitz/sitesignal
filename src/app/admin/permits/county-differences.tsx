import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";

export type Differences = Record<string, { from: string; to: string }>;

const shown = (value: string) =>
  Object.hasOwn(PROJECT_TYPES, value) ? PROJECT_TYPES[value as ProjectType] : value || "Empty";

/** What the county says now, beside what was held or last seen. */
export function CountyDifferences({ differences }: { differences: Differences }) {
  return (
    <dl className="grid gap-1.5">
      {Object.entries(differences).map(([field, { from, to }]) => (
        <div key={field}>
          <dt className="text-xs text-muted-on-tint">{field}</dt>
          <dd className="whitespace-pre-line wrap-anywhere">
            <span className="text-muted-foreground">Was: </span>
            {shown(from)}
          </dd>
          <dd className="whitespace-pre-line wrap-anywhere">
            <span className="text-muted-foreground">County now: </span>
            {shown(to)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
