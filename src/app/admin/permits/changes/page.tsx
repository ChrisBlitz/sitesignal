import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { formatInstant } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { CHANGES_SHOWN, listOpenCountyChanges } from "@/lib/permits/queries";
import { CountyDifferences, type Differences } from "../county-differences";
import { ReviewChange } from "../review-change";

export const metadata: Metadata = { title: "County changes" };

export default async function CountyChangesPage() {
  await requireAdmin();
  const { rows, total } = await listOpenCountyChanges();

  return (
    <>
      <Link
        href="/admin/permits"
        className="mb-3 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground phone:min-h-11"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Permits
      </Link>
      <PageHeader title="County changes">
        {total > CHANGES_SHOWN ? `The oldest ${CHANGES_SHOWN} of ${total}.` : "Permits the county now describes differently."}
      </PageHeader>

      {rows.length === 0 ? (
        <EmptyState title="Nothing to review">
          Changes found by a county report import are listed here.
        </EmptyState>
      ) : (
        <ol className="max-w-2xl rounded-lg border">
          {rows.map((item) => (
            <li key={item.id} className="grid gap-3 border-t p-4 first:border-t-0">
              <div>
                <h2 className="font-medium wrap-anywhere">
                  <Link href={`/admin/permits/${item.permit.id}`} className="underline underline-offset-2">
                    <span className="font-mono">{item.permit.permit_number}</span>, {item.permit.address},{" "}
                    {item.permit.city}
                  </Link>
                </h2>
                <p className="text-muted-foreground wrap-anywhere">
                  From {item.file_name || "an unnamed file"}, {formatInstant(new Date(item.created_at))}
                </p>
              </div>
              <CountyDifferences differences={item.differences as Differences} />
              <ReviewChange id={item.id} />
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
