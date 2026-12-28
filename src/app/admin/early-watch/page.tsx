import type { Metadata } from "next";
import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { EvidenceMark } from "@/components/evidence-mark";
import { PageHeader } from "@/components/page";
import { Pager } from "@/components/pager";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { dayOf, formatDay } from "@/lib/dates";
import { LEADS_PER_PAGE, listEarlyWatch } from "@/lib/leads/queries";
import { requireAdmin } from "@/lib/permissions";
import { parsePermitFilters } from "@/lib/validation/permit";

export const metadata: Metadata = { title: "Early Watch" };

export default async function EarlyWatchPage({ searchParams }: PageProps<"/admin/early-watch">) {
  await requireAdmin();
  const { page } = parsePermitFilters(await searchParams);
  const { rows, total } = await listEarlyWatch(page);
  const pages = Math.max(1, Math.ceil(total / LEADS_PER_PAGE));
  const today = dayOf(new Date());

  return (
    <>
      <PageHeader title="Early Watch">
        <span role="status">
          {total} waiting. Real prospects that are too early; none count as qualified leads.
        </span>
      </PageHeader>

      {rows.length ? (
        <DataTable
          label="Early Watch"
          rows={rows}
          rowKey={(row) => row.permit_id}
          columns={[
            {
              key: "prospect",
              header: "Prospect",
              cell: (row) => (
                <Link
                  href={`/admin/research/${row.permit_id}`}
                  className="wrap-anywhere underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
                >
                  {row.permit.link?.lead.business_name ||
                    `${row.permit.address}, ${row.permit.city}`}
                </Link>
              ),
            },
            {
              key: "permit",
              header: "Permit number",
              cell: (row) => (
                <span className="font-mono wrap-anywhere">{row.permit.permit_number}</span>
              ),
            },
            {
              key: "why",
              header: "Why it's waiting",
              cell: (row) => <span className="wrap-anywhere">{row.waiting_reason}</span>,
            },
            {
              key: "opening",
              header: "Estimated opening",
              cell: (row) =>
                row.estimated_opening ? (
                  <span className="inline-flex flex-wrap items-center gap-x-2 wrap-anywhere">
                    {row.estimated_opening}
                    <EvidenceMark evidence={{ kind: "estimate" }} />
                  </span>
                ) : (
                  <span className="text-muted-foreground">Not known</span>
                ),
            },
            {
              key: "recheck",
              header: "Check again",
              cell: (row) => (
                <span className="inline-flex flex-wrap items-center gap-x-3 whitespace-nowrap">
                  {formatDay(row.recheck_on)}
                  {row.recheck_on <= today ? (
                    <StatusMark status={{ label: "Due", shape: "solid", tone: "warning" }} />
                  ) : null}
                </span>
              ),
            },
          ]}
        />
      ) : (
        <EmptyState
          title={page > 1 ? "There's nothing on this page" : "Nothing is waiting"}
          action={
            <Button asChild variant="outline">
              <Link href={page > 1 ? "/admin/early-watch" : "/admin/research"}>
                {page > 1 ? "Go to the first page" : "Go to lead research"}
              </Link>
            </Button>
          }
        >
          {page > 1
            ? "The list is shorter than it was."
            : "Move a permit here from lead research when it's too early."}
        </EmptyState>
      )}
      <Pager path="/admin/early-watch" page={page} pages={pages} />
    </>
  );
}
