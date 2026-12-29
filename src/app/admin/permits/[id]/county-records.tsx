import { formatInstant } from "@/lib/dates";
import { COUNTY_COLUMNS } from "@/lib/permits/county";
import type { listCountyRecords } from "@/lib/permits/queries";
import { CountyDifferences, type Differences } from "../county-differences";
import { ReviewChange } from "../review-change";

/** The database doesn't keep key order, so the county's is put back. New columns go last. */
function inCountyOrder(record: Record<string, string>): [string, string][] {
  const known: readonly string[] = COUNTY_COLUMNS;
  const extra = Object.keys(record).filter((column) => !known.includes(column));
  return [...known.filter((column) => column in record), ...extra.sort()].map((column) => [column, record[column]]);
}

/** The county's own rows for this permit, kept as they arrived. */
export function CountyRecords({ records }: { records: Awaited<ReturnType<typeof listCountyRecords>> }) {
  if (!records.length) return null;
  return (
    <section aria-labelledby="county-records" className="mt-6 max-w-2xl">
      <h2 id="county-records" className="mb-2 text-section font-semibold">
        County records
      </h2>
      <ol className="rounded-lg border">
        {records.map((item) => (
          <li key={item.id} className="grid gap-3 border-t p-4 first:border-t-0">
            <div>
              <h3 className="font-medium wrap-anywhere">{item.file_name || "Unnamed file"}</h3>
              <p className="text-muted-foreground wrap-anywhere">
                Row {item.sheet_row}, imported {formatInstant(new Date(item.created_at))}. Import{" "}
                <span className="font-mono">{item.import_id.slice(0, 8)}</span>.
              </p>
            </div>
            {item.needs_review ? (
              <>
                <p className="font-medium">
                  {item.reviewed_at
                    ? `Change reviewed by ${item.reviewer_email || "an unknown account"}, ${formatInstant(new Date(item.reviewed_at))}`
                    : "Needs review: the county's row changed. Your permit was not changed."}
                </p>
                <CountyDifferences differences={item.differences as Differences} />
                {item.reviewed_at ? null : <ReviewChange id={item.id} />}
              </>
            ) : null}
            <details>
              <summary className="cursor-pointer text-primary underline underline-offset-2 phone:min-h-11 phone:content-center">
                Original county row
              </summary>
              <dl className="mt-2 grid gap-1.5">
                {inCountyOrder(item.record as Record<string, string>).map(([column, value]) => (
                  <div key={column}>
                    <dt className="text-xs text-muted-on-tint">{column}</dt>
                    <dd className="whitespace-pre-line wrap-anywhere">{value || "Empty"}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
