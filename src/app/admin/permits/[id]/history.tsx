import { formatDay, formatInstant, isDay } from "@/lib/dates";
import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";

const LABELS: Record<string, string> = {
  permit_number: "Permit number",
  issuing_authority: "Issuing authority",
  address: "Property address",
  city: "City",
  county: "County",
  project_type: "Project type",
  issue_date: "Issue date",
  applicant: "Applicant",
  description: "Description",
  source_url: "Source link",
  removed_at: "Removed",
};

function show(field: string, value: unknown): string {
  const text = typeof value === "string" ? value : "";
  if (!text) return "Empty";
  if (field === "project_type") return PROJECT_TYPES[text as ProjectType] ?? text;
  if (field === "issue_date" && isDay(text)) return formatDay(text);
  if (field === "removed_at") return formatInstant(new Date(text));
  return text;
}

type Changes = Record<string, { from: unknown; to: unknown }>;

export function EditHistory({
  edits,
}: {
  edits: {
    id: number;
    editor_email: string;
    edited_at: string;
    changes: unknown;
    kind: string;
    reason: string;
  }[];
}) {
  return (
    <section aria-labelledby="history" className="mt-6 max-w-2xl">
      <h2 id="history" className="mb-2 text-section font-semibold">
        Edit history
      </h2>
      {edits.length === 0 ? (
        <p className="text-muted-foreground">No changes since it was added.</p>
      ) : (
        <ol className="rounded-lg border">
          {edits.map((edit) => (
            <li key={edit.id} className="border-t p-4 first:border-t-0">
              <p className="wrap-break-word">
                <span className="font-medium">{edit.editor_email || "Unknown account"}</span>{" "}
                <span className="text-muted-foreground">
                  {formatInstant(new Date(edit.edited_at))}
                </span>
              </p>
              {edit.kind === "edit" ? null : (
                <p className="mt-1 wrap-anywhere">
                  <span className="font-medium">{edit.kind === "removal" ? "Removal" : "Correction"}:</span>{" "}
                  {edit.reason}
                </p>
              )}
              <dl className="mt-2 grid gap-2">
                {Object.entries(edit.changes as Changes)
                  .filter(([field]) => field !== "import_id")
                  .map(([field, change]) => (
                  <div key={field}>
                    <dt className="text-xs text-muted-foreground">{LABELS[field] ?? field}</dt>
                    <dd className="wrap-anywhere">
                      <del className="text-muted-foreground">{show(field, change.from)}</del>
                      <span className="sr-only"> changed to </span>
                      <span aria-hidden="true"> → </span>
                      <ins className="no-underline">{show(field, change.to)}</ins>
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
