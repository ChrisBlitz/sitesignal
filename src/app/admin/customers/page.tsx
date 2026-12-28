import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { COMPANIES_PER_PAGE, listCompanies, parseCompanyFilters } from "@/lib/companies/queries";
import { dayOf, formatDay } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { ACCOUNT_STATUSES, type AccountStatus } from "@/lib/ui/statuses";
import { areaText, specialtyText } from "./text";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: PageProps<"/admin/customers">) {
  await requireAdmin();
  const filters = parseCompanyFilters(await searchParams);
  const { rows, total, pastEnd } = await listCompanies(filters);
  const filtered = Boolean(filters.q || filters.status);
  const pages = Math.max(1, Math.ceil(total / COMPANIES_PER_PAGE));
  const noun = total === 1 ? "company" : "companies";
  const href = (page: number) => {
    const query = new URLSearchParams();
    if (filters.q) query.set("q", filters.q);
    if (filters.status) query.set("status", filters.status);
    if (page > 1) query.set("page", String(page));
    return query.size ? `/admin/customers?${query}` : "/admin/customers";
  };

  return (
    <>
      <PageHeader title="Customers">
        {pastEnd ? null : (
          <span role="status">{filtered ? `${total} matching ${noun}` : `${total} ${noun}`}</span>
        )}
      </PageHeader>

      {/* Keyed, so the fields follow the address when it changes. */}
      <Form
        key={`${filters.q}|${filters.status}`}
        action="/admin/customers"
        role="search"
        className="mb-4 flex flex-wrap gap-2"
      >
        <Input
          type="search"
          name="q"
          aria-label="Search company or email"
          placeholder="Search company or email"
          defaultValue={filters.q}
          className="w-[308px] phone:w-full"
        />
        <NativeSelect
          name="status"
          aria-label="Status"
          defaultValue={filters.status}
          className="phone:w-full"
        >
          <NativeSelectOption value="">All statuses</NativeSelectOption>
          {Object.entries(ACCOUNT_STATUSES).map(([value, status]) => (
            <NativeSelectOption key={value} value={value}>
              {status.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </Form>

      {rows.length ? (
        <DataTable
          label="Customers"
          rows={rows}
          rowKey={(company) => company.id}
          columns={[
            {
              key: "company",
              header: "Company",
              cell: (company) => (
                <>
                  <Link
                    href={`/admin/customers/${company.id}`}
                    className="wrap-anywhere underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
                  >
                    {company.name}
                  </Link>
                  {/* One user per company for now. */}
                  <span className="block text-xs font-normal wrap-anywhere text-muted-foreground">
                    {company.members?.user?.email}
                  </span>
                </>
              ),
            },
            { key: "area", header: "Service area", cell: (company) => areaText(company) },
            { key: "specialty", header: "Specialty", cell: (company) => specialtyText(company) },
            {
              key: "joined",
              header: "Signed up",
              cell: (company) => (
                <span className="whitespace-nowrap">
                  {formatDay(dayOf(new Date(company.created_at)))}
                </span>
              ),
            },
            {
              key: "status",
              header: "Status",
              cell: (company) => (
                <StatusMark status={ACCOUNT_STATUSES[company.account_status as AccountStatus]} />
              ),
            },
          ]}
        />
      ) : (
        <EmptyState
          title={
            pastEnd ? "There's nothing on this page" : filtered ? "No companies match" : "No customers yet"
          }
          action={
            pastEnd || filtered ? (
              <Button asChild variant="outline">
                <Link href={pastEnd ? href(1) : "/admin/customers"}>
                  {pastEnd ? "Go to the first page" : "Clear filters"}
                </Link>
              </Button>
            ) : undefined
          }
        >
          {pastEnd
            ? "The list is shorter than it was."
            : filtered
              ? "Try a different name, email or status."
              : "A company appears here once someone registers."}
        </EmptyState>
      )}

      {pages > 1 && !pastEnd ? (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3">
          {filters.page > 1 ? (
            <Button asChild variant="outline">
              <Link href={href(filters.page - 1)}>Previous</Link>
            </Button>
          ) : (
            <span />
          )}
          <span className="text-muted-foreground">
            Page {filters.page} of {pages}
          </span>
          {filters.page < pages ? (
            <Button asChild variant="outline">
              <Link href={href(filters.page + 1)}>Next</Link>
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
