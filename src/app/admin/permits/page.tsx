import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Upload } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/dates";
import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";
import { requireAdmin } from "@/lib/permissions";
import { listCounties, listOpenCountyChanges, listPermits, PERMITS_PER_PAGE } from "@/lib/permits/queries";
import { PERMIT_STATUSES, type PermitStatus } from "@/lib/ui/statuses";
import { parsePermitFilters, type PermitFilters } from "@/lib/validation/permit";
import { Filters } from "./filters";

export const metadata: Metadata = { title: "Permits" };

function pageHref(filters: PermitFilters, page: number) {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.county) params.set("county", filters.county);
  if (filters.status) params.set("status", filters.status);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/permits?${query}` : "/admin/permits";
}

const addButton = (
  <Button asChild>
    <Link href="/admin/permits/new">
      <Plus aria-hidden="true" />
      Add permit
    </Link>
  </Button>
);

const headerActions = (
  <div className="flex flex-wrap gap-2">
    <Button asChild variant="outline">
      <Link href="/admin/permits/import">
        <Upload aria-hidden="true" />
        Import permits
      </Link>
    </Button>
    {addButton}
  </div>
);

export default async function PermitsPage({ searchParams }: PageProps<"/admin/permits">) {
  await requireAdmin();
  const filters = parsePermitFilters(await searchParams);
  const [{ rows, total, pastEnd }, counties, changes] = await Promise.all([
    listPermits(filters),
    listCounties(),
    listOpenCountyChanges(),
  ]);
  const filtered = Boolean(filters.q || filters.county || filters.status);
  const pages = Math.max(1, Math.ceil(total / PERMITS_PER_PAGE));
  const noun = total === 1 ? "permit" : "permits";

  return (
    <>
      <PageHeader title="Permits" action={headerActions}>
        {pastEnd ? null : (
          <span role="status">{filtered ? `${total} matching ${noun}` : `${total} ${noun}`}</span>
        )}
      </PageHeader>
      {changes.total ? (
        <p className="mb-4">
          <Link
            href="/admin/permits/changes"
            className="inline-flex items-center text-primary underline underline-offset-2 phone:min-h-11"
          >
            {changes.total} county {changes.total === 1 ? "change" : "changes"} to review
          </Link>
        </p>
      ) : null}
      <Filters filters={filters} counties={counties} />

      {pastEnd ? (
        <EmptyState
          title="There's nothing on this page"
          action={
            <Button asChild variant="outline">
              <Link href={pageHref(filters, 1)}>Go to the first page</Link>
            </Button>
          }
        >
          The list is shorter than it was.
        </EmptyState>
      ) : rows.length === 0 && filtered ? (
        <EmptyState
          title="No permits match"
          action={
            <Button asChild variant="outline">
              <Link href="/admin/permits">Clear filters</Link>
            </Button>
          }
        >
          Try a different number, address, county or status.
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title="No permits yet" action={headerActions}>
          Add a permit or import a file to start researching leads.
        </EmptyState>
      ) : (
        <DataTable
          label="Permits"
          rows={rows}
          rowKey={(permit) => permit.id}
          columns={[
            {
              key: "number",
              header: "Permit number",
              cell: (permit) => (
                <Link
                  href={`/admin/permits/${permit.id}`}
                  className="font-mono underline-offset-2 hover:underline lg:whitespace-nowrap phone:inline-flex phone:min-h-11 phone:items-center"
                >
                  {permit.permit_number}
                </Link>
              ),
            },
            {
              key: "address",
              header: "Property address",
              cell: (permit) => `${permit.address}, ${permit.city}`,
            },
            { key: "county", header: "County", cell: (permit) => permit.county?.name },
            {
              key: "type",
              header: "Project type",
              cell: (permit) => PROJECT_TYPES[permit.project_type as ProjectType],
            },
            {
              key: "issued",
              header: "Issue date",
              cell: (permit) => <span className="whitespace-nowrap">{formatDay(permit.issue_date)}</span>,
            },
            {
              key: "status",
              header: "Research status",
              cell: (permit) => (
                <StatusMark status={PERMIT_STATUSES[permit.display_status as PermitStatus]} />
              ),
            },
          ]}
        />
      )}

      {pages > 1 && !pastEnd ? (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3">
          {filters.page > 1 ? (
            <Button asChild variant="outline">
              <Link href={pageHref(filters, filters.page - 1)}>Previous</Link>
            </Button>
          ) : (
            <span />
          )}
          <span className="text-muted-foreground">
            Page {filters.page} of {pages}
          </span>
          {filters.page < pages ? (
            <Button asChild variant="outline">
              <Link href={pageHref(filters, filters.page + 1)}>Next</Link>
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
