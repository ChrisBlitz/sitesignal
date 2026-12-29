import type { Metadata } from "next";
import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { Pager } from "@/components/pager";
import { SlotMeter } from "@/components/slot-meter";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { dayOf, formatDay } from "@/lib/dates";
import { BUSINESS_TYPES, type BusinessType } from "@/lib/domain";
import { LEADS_PER_PAGE, listQualified } from "@/lib/leads/queries";
import { MAX_COMPANIES_PER_LEAD } from "@/lib/matching/eligibility";
import { requireAdmin } from "@/lib/permissions";
import { parsePermitFilters } from "@/lib/validation/permit";
import { IncorrectButton } from "../research/decision-buttons";

export const metadata: Metadata = { title: "Qualified leads" };

type Lead = Awaited<ReturnType<typeof listQualified>>["rows"][number];

const day = (instant: string) => formatDay(dayOf(new Date(instant)));

const business = {
  key: "business",
  header: "Business",
  cell: (lead: Lead) => (
    <Link
      href={`/admin/research/${lead.main.id}`}
      className="wrap-anywhere underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
    >
      {lead.business_name}
    </Link>
  ),
};

const address = {
  key: "address",
  header: "Property address",
  cell: (lead: Lead) => (
    <>
      {lead.main.address}, {lead.main.city}
      {lead.main.county && !lead.main.county.is_live ? (
        <span className="block text-xs text-warning-text">
          {lead.main.county.name} County isn&apos;t live yet, so no customer can receive it.
        </span>
      ) : null}
    </>
  ),
};

export default async function QualifiedLeadsPage({ searchParams }: PageProps<"/admin/leads">) {
  await requireAdmin();
  const params = await searchParams;
  const { page } = parsePermitFilters(params);
  const [{ rows, total }, incorrect] = await Promise.all([
    listQualified({ page }),
    listQualified({ incorrect: true }),
  ]);
  const pages = Math.max(1, Math.ceil(total / LEADS_PER_PAGE));

  return (
    <>
      <PageHeader title="Qualified leads">
        <span role="status">
          {total} qualified {total === 1 ? "lead" : "leads"}
        </span>
      </PageHeader>
      {params.done === "incorrect" && incorrect.rows.some((l) => l.main.id === params.permit) ? (
        <p role="status" className="mb-4 rounded-md border bg-surface px-3 py-2">
          Marked incorrect.
        </p>
      ) : null}

      {rows.length ? (
        <DataTable
          label="Qualified leads"
          rows={rows}
          rowKey={(lead) => lead.id}
          columns={[
            {
              ...business,
              cell: (lead: Lead) => (
                <>
                  {business.cell(lead)}
                  <span className="hidden text-xs font-normal text-muted-foreground compact:block phone:hidden">
                    {BUSINESS_TYPES[lead.business_type as BusinessType]}
                  </span>
                </>
              ),
            },
            address,
            {
              key: "type",
              header: "Business type",
              className: "compact:hidden phone:block",
              cell: (lead) => BUSINESS_TYPES[lead.business_type as BusinessType],
            },
            {
              key: "permit",
              header: "Permit number",
              cell: (lead) => (
                <span className="font-mono wrap-anywhere">
                  {lead.main.permit_number}
                  {lead.permitCount > 1 ? ` +${lead.permitCount - 1}` : ""}
                </span>
              ),
            },
            {
              key: "qualified",
              header: "Qualified",
              className: "compact:hidden phone:block",
              cell: (lead) => (
                <span className="whitespace-nowrap">{day(lead.qualified_at!)}</span>
              ),
            },
            {
              key: "spots",
              header: "Spots",
              cell: (lead) => (
                <Link
                  href={`/admin/matching?lead=${lead.id}`}
                  aria-label={`${lead.spotsUsed} of ${MAX_COMPANIES_PER_LEAD} spots used. Match ${lead.business_name}`}
                  className="inline-flex items-center gap-2 whitespace-nowrap underline-offset-2 hover:underline phone:min-h-11"
                >
                  {/* The count alone fits a tablet. */}
                  <span aria-hidden="true" className="compact:hidden phone:inline">
                    <SlotMeter filled={lead.spotsUsed} total={MAX_COMPANIES_PER_LEAD} label="" />
                  </span>
                  <span>
                    {lead.spotsUsed} of {MAX_COMPANIES_PER_LEAD}
                  </span>
                </Link>
              ),
            },
            {
              key: "actions",
              header: "Actions",
              align: "right",
              cell: (lead) => (
                <IncorrectButton
                  from="list"
                  where={{ permitId: lead.main.id, leadId: lead.id, seen: lead.updated_at }}
                  business={lead.business_name}
                  trigger={
                    <Button variant="outline" aria-label={`Mark incorrect: ${lead.business_name}`}>
                      Mark incorrect
                    </Button>
                  }
                />
              ),
            },
          ]}
        />
      ) : (
        <EmptyState
          title={page > 1 ? "There's nothing on this page" : "No qualified leads"}
          action={
            <Button asChild variant="outline">
              <Link href={page > 1 ? "/admin/leads" : "/admin/research"}>
                {page > 1 ? "Go to the first page" : "Go to lead research"}
              </Link>
            </Button>
          }
        >
          {page > 1
            ? "The list is shorter than it was."
            : "A lead appears here once you qualify it."}
        </EmptyState>
      )}
      <Pager path="/admin/leads" page={page} pages={pages} />

      {incorrect.total ? (
        <section aria-labelledby="incorrect" className="mt-8">
          <h2 id="incorrect" className="mb-2 text-section font-semibold">
            Marked incorrect
          </h2>
          <p className="mb-2 text-xs text-muted-foreground">
            These don&apos;t count. Open one to see why or to reopen it.
            {incorrect.total > incorrect.rows.length
              ? ` Showing the latest ${incorrect.rows.length} of ${incorrect.total}.`
              : null}
          </p>
          <DataTable
            label="Marked incorrect"
            rows={incorrect.rows}
            rowKey={(lead) => lead.id}
            columns={[
              business,
              address,
              {
                key: "reason",
                header: "What was wrong",
                cell: (lead) => <span className="wrap-anywhere">{lead.invalidated_reason}</span>,
              },
              {
                key: "marked",
                header: "Marked",
                cell: (lead) => (
                  <span className="whitespace-nowrap">{day(lead.invalidated_at!)}</span>
                ),
              },
            ]}
          />
        </section>
      ) : null}
    </>
  );
}
