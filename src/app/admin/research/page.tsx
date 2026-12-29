import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { listQueue, QUEUE_PER_PAGE } from "@/lib/leads/queries";
import { requireAdmin } from "@/lib/permissions";
import { parseQueueFilters, type QueueFilters } from "@/lib/permits/opportunity";
import { QueueFiltersForm } from "./filters";
import { ResearchQueue } from "./queue";

export const metadata: Metadata = { title: "Lead research" };

function pageHref({ show, sort }: QueueFilters, page: number) {
  const params = new URLSearchParams();
  if (show) params.set("show", show);
  if (sort === "date") params.set("sort", sort);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/research?${query}` : "/admin/research";
}

export default async function ResearchPage({ searchParams }: PageProps<"/admin/research">) {
  await requireAdmin();
  const filters = parseQueueFilters(await searchParams);
  const { page, show } = filters;
  const { rows, total, hidden } = await listQueue(filters);
  const pages = Math.max(1, Math.ceil(total / QUEUE_PER_PAGE));

  return (
    <>
      <PageHeader
        title="Lead research"
        action={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/admin/research/identities">Identity review</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/admin/research/contacts">Contact queue</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/admin/research/summary">Permit summary</Link>
            </Button>
          </div>
        }
      >
        <span role="status">
          {total} {total === 1 ? "permit" : "permits"} {show ? "shown" : "to research"}
          {hidden ? `, ${hidden} excluded not shown` : ""}
        </span>
      </PageHeader>
      <QueueFiltersForm filters={filters} />

      {rows.length ? (
        <div className="max-w-2xl">
          <ResearchQueue rows={rows} />
        </div>
      ) : page > 1 ? (
        <EmptyState
          title="There's nothing on this page"
          action={
            <Button asChild variant="outline">
              <Link href={pageHref(filters, 1)}>Go to the first page</Link>
            </Button>
          }
        >
          The queue is shorter than it was.
        </EmptyState>
      ) : show || hidden ? (
        <EmptyState
          title="No permits in this view"
          action={
            <Button asChild variant="outline">
              <Link href={show ? "/admin/research" : "/admin/research?show=excluded"}>
                {show ? "Show the usual queue" : "See excluded permits"}
              </Link>
            </Button>
          }
        >
          {show ? "No open permit has this class." : "Every open permit is classed as excluded."}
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
              <Link href={pageHref(filters, page - 1)}>Previous</Link>
            </Button>
          ) : (
            <span />
          )}
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Button asChild variant="outline">
              <Link href={pageHref(filters, page + 1)}>Next</Link>
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
