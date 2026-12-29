import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { formatInstant } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { IMPORTS_SHOWN, listImports } from "@/lib/permits/queries";
import { RemoveImported } from "../remove-imported";

export const metadata: Metadata = { title: "Past imports" };

export default async function ImportsPage() {
  await requireAdmin();
  const imports = await listImports();

  return (
    <>
      <Link
        href="/admin/permits"
        className="mb-3 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground phone:min-h-11"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Permits
      </Link>
      <PageHeader title="Past imports">
        {imports.length === IMPORTS_SHOWN ? `The latest ${IMPORTS_SHOWN}.` : "Every import, newest first."}
      </PageHeader>

      {imports.length === 0 ? (
        <EmptyState
          title="No imports yet"
          action={
            <Button asChild variant="outline">
              <Link href="/admin/permits/import">Import permits</Link>
            </Button>
          }
        >
          Imported files are listed here.
        </EmptyState>
      ) : (
        <ol className="max-w-2xl rounded-lg border">
          {imports.map((item) => (
            <li key={item.id} className="grid gap-2 border-t p-4 first:border-t-0">
              <h2 className="font-medium wrap-anywhere">{item.file_name || "Unnamed file"}</h2>
              <p className="text-muted-foreground wrap-anywhere">
                {formatInstant(new Date(item.imported_at))} by {item.importer_email || "an unknown account"}
              </p>
              <p>
                {item.imported_count} imported, {item.duplicate_count} duplicate, {item.invalid_count} needing
                fixes, {item.failed_count} failed.
              </p>
              {item.format === "county" ? (
                <p className="text-muted-foreground wrap-anywhere">
                  County report: {item.changed_count} changed, {item.removed_skipped_count} removed earlier,{" "}
                  {item.left_out_count} left out. Import{" "}
                  <span className="font-mono">{item.id.slice(0, 8)}</span>.
                </p>
              ) : null}
              {/* Always the same component, so its message survives the list refreshing. */}
              <RemoveImported
                target={{ importId: item.id }}
                label={
                  item.removable > 0
                    ? `Remove ${item.removable} still-new ${item.removable === 1 ? "permit" : "permits"}`
                    : null
                }
              />
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
