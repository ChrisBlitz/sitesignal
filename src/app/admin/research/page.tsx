import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { listQueue, QUEUE_PER_PAGE } from "@/lib/leads/queries";
import { requireAdmin } from "@/lib/permissions";
import { parsePermitFilters } from "@/lib/validation/permit";
import { ResearchQueue } from "./queue";

export const metadata: Metadata = { title: "Lead research" };

export default async function ResearchPage({ searchParams }: PageProps<"/admin/research">) {
  await requireAdmin();
  const { page } = parsePermitFilters(await searchParams);
  const { rows, total } = await listQueue(page);
  const pages = Math.max(1, Math.ceil(total / QUEUE_PER_PAGE));

  return (
    <>
      <PageHeader title="Lead research">
        <span role="status">
          {total} {total === 1 ? "permit" : "permits"} to research
        </span>
      </PageHeader>

      {rows.length ? (
        <div className="max-w-2xl">
          <ResearchQueue rows={rows} />
        </div>
      ) : page > 1 ? (
        <EmptyState
          title="There's nothing on this page"
          action={
            <Button asChild variant="outline">
              <Link href="/admin/research">Go to the first page</Link>
            </Button>
          }
        >
          The queue is shorter than it was.
        </EmptyState>
      ) : (
        <EmptyState
          title="Nothing to research"
          action={
            <Button asChild variant="outline">
              <Link href="/admin/permits">Go to permits</Link>
            </Button>
          }
        >
          New permits appear here as you add or import them.
        </EmptyState>
      )}

      {pages > 1 && rows.length ? (
        <nav aria-label="Pages" className="mt-4 flex max-w-2xl items-center justify-between gap-3">
          {page > 1 ? (
            <Button asChild variant="outline">
              <Link href={`/admin/research?page=${page - 1}`}>Previous</Link>
            </Button>
          ) : (
            <span />
          )}
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Button asChild variant="outline">
              <Link href={`/admin/research?page=${page + 1}`}>Next</Link>
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
