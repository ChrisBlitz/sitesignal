import type { Metadata } from "next";
import Link from "next/link";
import { Check, X } from "lucide-react";
import { z } from "zod";
import { cn } from "cn";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page";
import { SlotMeter } from "@/components/slot-meter";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { dayOf, formatDay } from "@/lib/dates";
import { BUSINESS_TYPES, specialtyFor, type BusinessType, type Specialty } from "@/lib/domain";
import { LEADS_PER_PAGE, listQualified } from "@/lib/leads/queries";
import {
  ineligibilityText,
  MAX_COMPANIES_PER_LEAD,
  REMOVAL_REASONS,
  type Ineligibility,
} from "@/lib/matching/eligibility";
import { getMatching, getMatchingLead } from "@/lib/matching/queries";
import { requireAdmin } from "@/lib/permissions";
import { loadReview } from "@/lib/review/load";
import { createClient } from "@/lib/supabase/server";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/ui/statuses";
import { parsePermitFilters } from "@/lib/validation/permit";
import { Concerns } from "../queue/concerns";
import { MatchAction } from "./match-action";

export const metadata: Metadata = { title: "Matching" };

type Company = Awaited<ReturnType<typeof getMatching>>["companies"][number];

const day = (instant: string) => formatDay(dayOf(new Date(instant)));
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

const address = (lead: string, page: number) =>
  `/admin/matching?lead=${lead}${page > 1 ? `&page=${page}` : ""}`;

function specialtyText(specialties: string[]) {
  if (specialties.length > 1) return "Office and medical";
  if (specialties[0] === "medical") return "Medical office";
  return specialties[0] === "office" ? "General office" : "None chosen";
}

function Fit({ fits, text }: { fits: boolean; text: string }) {
  const Icon = fits ? Check : X;
  return (
    <span className={cn("inline-flex items-center gap-1.5", fits ? "text-success" : "text-destructive")}>
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {text}
      <span className="sr-only">{fits ? "(matches)" : "(doesn't match)"}</span>
    </span>
  );
}

export default async function MatchingPage({ searchParams }: PageProps<"/admin/matching">) {
  await requireAdmin();
  const params = await searchParams;
  const { page } = parsePermitFilters(params);
  const list = await listQualified({ page });
  const pages = Math.max(1, Math.ceil(list.total / LEADS_PER_PAGE));
  const asked = z.uuid().safeParse(params.lead);
  const chosen = asked.success ? asked.data : list.rows[0]?.id;
  const lead = chosen ? await getMatchingLead(chosen) : null;

  const header = (
    <PageHeader title="Customer matching">Three companies per lead, at most.</PageHeader>
  );

  if (!list.total && !lead) {
    return (
      <>
        {header}
        <EmptyState
          title="No qualified leads"
          action={
            <Button asChild variant="outline">
              <Link href="/admin/research">Go to lead research</Link>
            </Button>
          }
        >
          A lead can be matched once you qualify it.
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="grid items-start gap-6 xl:grid-cols-[260px_minmax(0,1fr)]">
        <section aria-labelledby="leads" className="min-w-0">
          <h2 id="leads" className="mb-2 text-section font-semibold">
            Qualified leads
          </h2>
          <ul className="max-h-60 overflow-y-auto rounded-lg xl:max-h-[calc(100vh-12rem)]">
            {list.rows.map((row) => (
              <li key={row.id}>
                <Link
                  href={address(row.id, page)}
                  aria-current={row.id === chosen ? "page" : undefined}
                  className="block rounded-lg border border-transparent p-3 hover:bg-surface aria-[current=page]:border-border aria-[current=page]:bg-surface"
                >
                  <span className="block font-medium wrap-anywhere">{row.business_name}</span>
                  <span className="block text-xs text-muted-on-tint">
                    {BUSINESS_TYPES[row.business_type as BusinessType]}, {row.main.city}
                  </span>
                  <span className="mt-1 flex items-center gap-2 text-xs text-muted-on-tint">
                    <SlotMeter
                      filled={row.spotsUsed}
                      total={MAX_COMPANIES_PER_LEAD}
                      label={`${row.spotsUsed} of ${MAX_COMPANIES_PER_LEAD} spots used`}
                    />
                    <span aria-hidden="true">
                      {row.spotsUsed} of {MAX_COMPANIES_PER_LEAD}
                      {row.spotsUsed >= MAX_COMPANIES_PER_LEAD ? ", full" : ""}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {pages > 1 ? (
            <nav aria-label="Pages" className="mt-2 flex items-center justify-between gap-2">
              {page > 1 ? (
                <Link
                  href={page > 2 ? `/admin/matching?page=${page - 1}` : "/admin/matching"}
                  className="text-primary underline"
                >
                  Previous
                </Link>
              ) : (
                <span />
              )}
              <span className="text-muted-foreground">
                Page {page} of {pages}
              </span>
              {page < pages ? (
                <Link href={`/admin/matching?page=${page + 1}`} className="text-primary underline">
                  Next
                </Link>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </section>

        <div className="min-w-0">
          {lead ? (
            <Matching lead={lead} />
          ) : (
            <EmptyState
              title="This lead can't be matched"
              action={
                <Button asChild variant="outline">
                  <Link href="/admin/matching">Show the newest lead</Link>
                </Button>
              }
            >
              It isn&apos;t qualified any more, or it was marked incorrect.
            </EmptyState>
          )}
        </div>
      </div>
    </>
  );
}

async function Matching({ lead }: { lead: NonNullable<Awaited<ReturnType<typeof getMatchingLead>>> }) {
  const [{ companies, removed, statuses }, [review]] = await Promise.all([
    getMatching(lead.id),
    loadReview(await createClient(), lead.id),
  ]);
  const businessType = lead.business_type as BusinessType;
  const needed: Specialty = specialtyFor(businessType);
  const holders = companies
    .filter((c) => c.assignment_id)
    .toSorted((a, b) => a.assigned_at.localeCompare(b.assigned_at));
  const left = MAX_COMPANIES_PER_LEAD - holders.length;
  const nameOf = (id: string) => companies.find((c) => c.company_id === id)?.name;
  // Nothing about a company changes why this lead can't go to anyone.
  const leadProblem = companies.find(
    (c) => c.problem === "county_not_live" || c.problem === "duplicate_lead",
  )?.problem as Ineligibility | undefined;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0 text-section font-semibold wrap-anywhere">
          <Link
            href={`/admin/research/${lead.permit.id}`}
            className="underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
          >
            {lead.business_name}
          </Link>
        </h2>
        <StatusMark
          status={{
            label: left ? `${count(left, "spot")} left` : "Full",
            shape: left ? "half" : "solid",
            tone: "teal",
          }}
        />
      </div>

      {review ? <Concerns lead={review} /> : null}

      {leadProblem ? (
        <p className="rounded-md border border-warning/40 px-3 py-2 text-warning-foreground">
          {leadProblem === "county_not_live"
            ? "This lead's county isn't live yet, so no company can receive it."
            : "This lead duplicates another, so no company can receive it. Open it to see which."}
        </p>
      ) : null}

      <ul aria-label="Spots" className="grid grid-cols-3 gap-2 phone:grid-cols-1">
        {Array.from({ length: MAX_COMPANIES_PER_LEAD }, (_, i) => {
          const holder = holders[i];
          return (
            <li
              key={holder?.company_id ?? `open-${i}`}
              className={cn(
                "min-w-0 rounded-md border p-3",
                holder ? "border-progress bg-surface" : "border-dashed border-muted-foreground/60",
              )}
            >
              {holder ? (
                <>
                  <span className="block font-medium wrap-anywhere">{holder.name}</span>
                  <span className="block text-xs">
                    {holder.delivered_at
                      ? `Sent ${day(holder.delivered_at)}. ${LEAD_STATUSES[(statuses.get(holder.assignment_id) ?? "not_contacted") as LeadStatus].label}`
                      : "Assigned, not sent"}
                  </span>
                </>
              ) : (
                <>
                  <span className="block text-muted-foreground">Open spot</span>
                  <span className="block text-xs text-muted-foreground">
                    Company {i + 1} of {MAX_COMPANIES_PER_LEAD}
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ul>

      {removed.length ? (
        <ul aria-label="Removed automatically" className="text-xs text-muted-foreground">
          {removed.map((event) => (
            <li key={event.id}>
              Removed {nameOf(event.company_id) ?? "a company"} on {day(event.at)} because{" "}
              {REMOVAL_REASONS[event.reason]}.
            </li>
          ))}
        </ul>
      ) : null}

      <section aria-labelledby="companies">
        <h3 id="companies" className="mb-2 text-section font-semibold">
          Companies
        </h3>
        {companies.length ? (
          <DataTable
            label="Companies"
            rows={companies}
            rowKey={(company: Company) => company.company_id}
            columns={[
              {
                key: "company",
                header: "Company",
                cell: (company) => (
                  <Link
                    href={`/admin/customers/${company.company_id}`}
                    className="wrap-anywhere underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
                  >
                    {company.name}
                  </Link>
                ),
              },
              {
                key: "area",
                header: "Service area",
                cell: (company) => (
                  <Fit
                    fits={company.counties.length > 0 && company.problem !== "outside_service_area"}
                    text={
                      company.counties.map((name) => `${name} County`).join(", ") || "None chosen"
                    }
                  />
                ),
              },
              {
                key: "specialty",
                header: "Specialty",
                cell: (company) => (
                  <Fit
                    fits={company.specialties.includes(needed)}
                    text={specialtyText(company.specialties)}
                  />
                ),
              },
              {
                key: "period",
                header: "This period",
                cell: (company) => (
                  <>
                    <span className="block whitespace-nowrap">
                      {count(company.delivered_leads + company.waiting_leads, "lead")}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {company.days_left === null
                        ? "No billing period"
                        : `${count(company.days_left, "day")} left`}
                    </span>
                  </>
                ),
              },
              {
                key: "action",
                header: "Action",
                align: "right",
                cell: (company) => (
                  <MatchAction
                    lead={{ id: lead.id, seen: lead.updated_at, businessType }}
                    company={{ id: company.company_id, name: company.name }}
                    assignmentId={company.assignment_id}
                    sent={company.delivered_at ? day(company.delivered_at) : null}
                    refusal={
                      company.problem
                        ? ineligibilityText(company.problem as Ineligibility, businessType)
                        : null
                    }
                  />
                ),
              },
            ]}
          />
        ) : (
          <EmptyState title="No companies yet">
            A company appears here once it signs up.
          </EmptyState>
        )}
      </section>
    </div>
  );
}
