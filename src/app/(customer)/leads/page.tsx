import type { Metadata } from "next";
import Link from "next/link";
import { Mail, Phone, User, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { leadsHref, parseLeadFilters } from "@/lib/customer-leads/filters";
import { CUSTOMER_LEADS_PER_PAGE, getLeadSummary, listMyLeads } from "@/lib/customer-leads/queries";
import { dayOf, formatDay } from "@/lib/dates";
import { BUSINESS_TYPES, PROJECT_TYPES, type BusinessType, type ProjectType } from "@/lib/domain";
import { requireCustomer } from "@/lib/permissions";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/ui/statuses";
import { Filters } from "./filters";

export const metadata: Metadata = { title: "Leads" };

type Row = Awaited<ReturnType<typeof listMyLeads>>["rows"][number];

const month = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long" });
const monthOf = (instant: string) => month.format(new Date(`${dayOf(new Date(instant))}T00:00:00Z`));

function Has({ icon: Icon, found, label }: { icon: LucideIcon; found: boolean; label: string }) {
  return (
    <>
      <Icon
        aria-hidden="true"
        className={cn("size-4", found ? "text-foreground" : "text-muted-foreground/40")}
      />
      <span className="sr-only">{found ? `${label}. ` : `No ${label.toLowerCase()}. `}</span>
    </>
  );
}

export default async function LeadsPage({ searchParams }: PageProps<"/leads">) {
  await requireCustomer();
  const filters = parseLeadFilters(await searchParams);
  const [summary, { rows, total, pastEnd }] = await Promise.all([
    getLeadSummary(),
    listMyLeads(filters),
  ]);
  const filtered = Boolean(filters.q || filters.county || filters.type || filters.project || filters.status);
  const pages = Math.max(1, Math.ceil(total / CUSTOMER_LEADS_PER_PAGE));
  const noun = (n: number) => (n === 1 ? "lead" : "leads");

  return (
    <>
      <PageHeader title="Leads">
        <span role="status">
          {!summary.total
            ? "None yet"
            : filtered
              ? `${total} matching ${noun(total)}`
              : `${summary.total} ${noun(summary.total)} since ${monthOf(summary.since!)}`}
        </span>
      </PageHeader>
      <Filters filters={filters} counties={summary.counties} />

      {!summary.total ? (
        <EmptyState title="Your first leads are on the way">
          Leads arrive with your first report.
        </EmptyState>
      ) : !rows.length ? (
        <EmptyState
          title={pastEnd ? "There's nothing on this page" : "No leads match"}
          action={
            <Button asChild variant="outline">
              <Link href={pastEnd ? leadsHref(filters, 1) : "/leads"}>
                {pastEnd ? "Go to the first page" : "Clear search and filters"}
              </Link>
            </Button>
          }
        >
          {pastEnd ? "The list is shorter than it was." : "Try a different search or filter."}
        </EmptyState>
      ) : (
        <>
          <DataTable
            label="Your leads"
            rows={rows}
            rowKey={(lead: Row) => lead.id}
            columns={[
              {
                key: "business",
                header: "Business",
                cell: (lead) => (
                  <>
                    <Link
                      href={`/leads/${lead.id}`}
                      className="wrap-anywhere underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
                    >
                      {lead.business_name}
                    </Link>
                    {lead.incorrect ? (
                      <span className="block text-xs font-normal text-destructive">Incorrect</span>
                    ) : lead.dispute_outcome ? (
                      <span className="block text-xs font-normal text-muted-foreground">
                        {lead.dispute_outcome === "open"
                          ? "Dispute being reviewed"
                          : lead.dispute_outcome === "confirmed"
                            ? "Dispute confirmed"
                            : "Dispute not upheld"}
                      </span>
                    ) : null}
                  </>
                ),
              },
              {
                key: "type",
                header: "Business type",
                cell: (lead) => BUSINESS_TYPES[lead.business_type as BusinessType],
              },
              {
                key: "project",
                header: "Project type",
                className: "compact:hidden phone:block",
                cell: (lead) => PROJECT_TYPES[lead.project_type as ProjectType],
              },
              {
                key: "location",
                header: "Location",
                cell: (lead) => `${lead.city}, ${lead.county}`,
              },
              {
                key: "issued",
                header: "Permit issued",
                cell: (lead) => (
                  <span className="whitespace-nowrap">{formatDay(lead.issue_date)}</span>
                ),
              },
              {
                key: "contact",
                header: "Contact",
                className: "compact:hidden phone:block",
                cell: (lead) => (
                  <span className="inline-flex gap-2">
                    <Has icon={Phone} found={lead.has_phone} label="Phone" />
                    <Has icon={Mail} found={lead.has_email} label="Email" />
                    <Has icon={User} found={lead.has_name} label="Named person" />
                  </span>
                ),
              },
              {
                key: "status",
                header: "Outreach status",
                cell: (lead) => <StatusMark status={LEAD_STATUSES[lead.status as LeadStatus]} />,
              },
            ]}
          />
          <details>
<summary className="cursor-pointer text-primary phone:flex phone:min-h-11 phone:items-center">About these icons</summary>
<p className="mt-3 text-xs text-muted-foreground">
            Every lead has a working phone or email and a job title to ask for. The person icon is
            solid when we also found a name.
          </p>
</details>
        </>
      )}

      {pages > 1 && !pastEnd ? (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3">
          {filters.page > 1 ? (
            <Button asChild variant="outline">
              <Link href={leadsHref(filters, filters.page - 1)}>Previous</Link>
            </Button>
          ) : (
            <span />
          )}
          <span className="text-muted-foreground">
            Page {filters.page} of {pages}
          </span>
          {filters.page < pages ? (
            <Button asChild variant="outline">
              <Link href={leadsHref(filters, filters.page + 1)}>Next</Link>
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
