import type { Metadata } from "next";
import Link from "next/link";
import { Check, X } from "lucide-react";
import { cn } from "cn";
import { PageHeader } from "@/components/page";
import { Pager } from "@/components/pager";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { BUSINESS_TYPES, specialtyFor, SPECIALTIES } from "@/lib/domain";
import { ineligibilityText } from "@/lib/matching/eligibility";
import { loadFindings } from "@/lib/enrichment/report";
import { requireAdmin } from "@/lib/permissions";
import { assessOccupancy, type Occupancy } from "@/lib/research/occupancy";
import { approvalBlockers } from "@/lib/review/auto-approval";
import { loadReview } from "@/lib/review/load";
import {
  openConcerns,
  requirements,
  suggest,
  viewOf,
  VIEWS,
  type ReviewLead,
  type View,
} from "@/lib/review/standing";
import { createClient } from "@/lib/supabase/server";
import { parsePermitFilters } from "@/lib/validation/permit";
import { ApproveButton, AssignButton } from "./buttons";
import { Concerns } from "./concerns";

export const metadata: Metadata = { title: "Work queue" };

const PER_PAGE = 20;

const INTRO: Record<View, string> = {
  review: "Research disagrees with these leads. Check each one, or fix the lead.",
  ready: "All nine requirements are met. A lead qualifies only when you approve it.",
  match:
    "Qualified, with a spot open. Suggested companies have the fewest leads this period, then the least time left.",
  missing: "Not qualified yet. Open the research to add what's missing.",
};

const EMPTY: Record<View, string> = {
  review: "Nothing needs a second look.",
  ready: "No lead is waiting for your approval.",
  match: "No qualified lead has an open spot.",
  missing: "No research is unfinished.",
};

export default async function QueuePage({ searchParams }: PageProps<"/admin/queue">) {
  await requireAdmin();
  const params = await searchParams;
  const supabase = await createClient();
  const [leads, findings] = await Promise.all([loadReview(supabase), loadFindings(supabase, new Date())]);
  const occupancy = new Map(
    findings.map((f) => [f.permitId, assessOccupancy(f.grade, f.matches.find((m) => m.name === f.businessName)).status]),
  );
  const lists = Object.fromEntries(
    Object.keys(VIEWS).map((view) => [view, leads.filter((lead) => viewOf(lead) === view)]),
  ) as Record<View, ReviewLead[]>;
  const view: View =
    typeof params.view === "string" && Object.hasOwn(VIEWS, params.view)
      ? (params.view as View)
      : ((Object.keys(VIEWS) as View[]).find((v) => lists[v].length) ?? "ready");
  const { page } = parsePermitFilters(params);
  const rows = lists[view].slice((page - 1) * PER_PAGE, page * PER_PAGE);

  return (
    <>
      <PageHeader title="Work queue">{INTRO[view]}</PageHeader>
      <nav aria-label="Lists" className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(VIEWS) as View[]).map((key) => (
          <Link
            key={key}
            href={`/admin/queue?view=${key}`}
            aria-current={key === view ? "page" : undefined}
            className="inline-flex min-h-9 items-center rounded-lg border px-3 hover:bg-surface aria-[current=page]:border-primary aria-[current=page]:bg-surface aria-[current=page]:font-medium phone:min-h-11"
          >
            {VIEWS[key]} {lists[key].length}
          </Link>
        ))}
      </nav>

      {rows.length ? (
        <ul aria-label={VIEWS[view]} className="grid max-w-3xl gap-3">
          {rows.map((lead) => (
            <li key={lead.leadId}>
              <Card lead={lead} view={view} occupancy={occupancy.get(lead.permitId) ?? null} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title={page > 1 ? "There's nothing on this page" : EMPTY[view]}
          action={
            <Button asChild variant="outline">
              <Link href={page > 1 ? `/admin/queue?view=${view}` : "/admin/research"}>
                {page > 1 ? "Go to the first page" : "Go to lead research"}
              </Link>
            </Button>
          }
        >
          {page > 1 ? "The list is shorter than it was." : "Leads appear here as you research permits."}
        </EmptyState>
      )}
      <Pager
        path={`/admin/queue?view=${view}`}
        page={page}
        pages={Math.max(1, Math.ceil(lists[view].length / PER_PAGE))}
      />
    </>
  );
}

function Card({ lead, view, occupancy }: { lead: ReviewLead; view: View; occupancy: Occupancy | null }) {
  const blockers = view === "ready" ? approvalBlockers(lead, occupancy) : [];
  const { facts } = lead;
  const name = facts.businessName || `${facts.address}, ${facts.city}`;
  const checks = requirements(lead);
  const met = checks.filter((c) => c.met).length;
  const open = openConcerns(lead).length;

  return (
    <article aria-label={name} className="grid gap-3 rounded-lg border p-4">
      <div>
        <h2 className="text-section font-semibold wrap-anywhere">
          <Link
            href={`/admin/research/${lead.permitId}`}
            className="underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
          >
            {name}
          </Link>
        </h2>
        <p className="text-xs text-muted-foreground">
          {[
            facts.businessType ? BUSINESS_TYPES[facts.businessType] : null,
            facts.businessName ? `${facts.address}, ${facts.city}` : null,
            `Permit ${facts.permitNumber}`,
            lead.qualifiedAt ? "Qualified" : "Not qualified yet",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {lead.countyLive ? null : (
          <p className="text-xs text-warning-text">
            This county isn&apos;t live yet, so no customer can receive it.
          </p>
        )}
      </div>

      <Concerns lead={lead} />

      {view === "ready" ? (
        <p className="text-xs text-muted-foreground">
          {blockers.length
            ? `Proposed automatic approval (off) would not cover this: ${blockers.join(" ")}`
            : "Proposed automatic approval (off) would cover this. It still needs your approval."}
        </p>
      ) : null}

      {view === "missing" ? (
        <ul aria-label={`Missing: ${name}`} className="grid gap-1">
          {checks
            .filter((c) => !c.met)
            .map((c) => (
              <li key={c.key}>
                <span className="font-medium">{c.label}:</span>{" "}
                <span className="text-muted-foreground">{c.hint}</span>
              </li>
            ))}
        </ul>
      ) : null}

      <details>
        <summary className="cursor-pointer text-primary phone:flex phone:min-h-11 phone:items-center">
          {met} of {checks.length} requirements met. Show the evidence
          <span className="sr-only"> for {name}</span>
        </summary>
        <dl className="mt-2 grid gap-2">
          {checks.map((c) => {
            const Icon = c.met ? Check : X;
            return (
              <div key={c.key} className="flex gap-2">
                <Icon
                  aria-hidden="true"
                  className={cn("mt-0.5 size-4 shrink-0", c.met ? "text-success" : "text-destructive")}
                />
                <div className="min-w-0">
                  <dt className="font-medium">
                    {c.label}
                    <span className="sr-only">{c.met ? ", met" : ", not met"}</span>
                  </dt>
                  <dd className="text-muted-foreground wrap-anywhere">{c.evidence}</dd>
                </div>
              </div>
            );
          })}
        </dl>
      </details>

      {view === "ready" ? (
        <div>
          <ApproveButton
            leadId={lead.leadId}
            seen={lead.version}
            checked={lead.checked}
            business={name}
          />
        </div>
      ) : null}
      {view === "match" ? <Matches lead={lead} name={name} /> : null}
      {view === "review" && open === 0 ? (
        <p className="text-muted-foreground">Fix the duplicate from the research screen.</p>
      ) : null}
    </article>
  );
}

function Matches({ lead, name }: { lead: ReviewLead; name: string }) {
  const suggested = suggest(lead);
  const businessType = lead.facts.businessType!;
  const needed = SPECIALTIES[specialtyFor(businessType)].toLowerCase();
  const others = lead.companies.filter((c) => c.problem && !c.assignment_id);
  const open = 3 - lead.spots;

  return (
    <div className="grid gap-2">
      <p>
        {lead.spots} of 3 spots used.
        {suggested.length ? ` Suggested for the ${open === 1 ? "last spot" : `${open} open`}:` : null}
      </p>
      {suggested.length ? (
        <ul aria-label={`Suggested companies: ${name}`} className="grid gap-1">
          {suggested.map((c) => (
            <li key={c.company_id} className="wrap-anywhere">
              <span className="font-medium">{c.name}</span>{" "}
              <span className="text-muted-foreground">
                Serves {c.counties.map((county) => `${county} County`).join(", ")}, does {needed},
                subscription current. {c.delivered_leads} sent and {c.waiting_leads} waiting this
                period{c.days_left === null ? "" : `, ${c.days_left} days left`}.
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">No company can receive this lead right now.</p>
      )}
      {others.length ? (
        <details>
          <summary className="cursor-pointer text-primary phone:flex phone:min-h-11 phone:items-center">
            {others.length} {others.length === 1 ? "company" : "companies"} can&apos;t receive it
            <span className="sr-only">: {name}</span>
          </summary>
          <ul className="mt-1 grid gap-1">
            {others.map((c) => (
              <li key={c.company_id} className="wrap-anywhere">
                {c.name}:{" "}
                <span className="text-muted-foreground">
                  {ineligibilityText(c.problem!, businessType)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        {suggested.length ? (
          <AssignButton
            leadId={lead.leadId}
            seen={lead.version}
            businessType={businessType}
            business={name}
            companies={suggested.map((c) => ({ id: c.company_id, name: c.name }))}
          />
        ) : null}
        <Link
          href={`/admin/matching?lead=${lead.leadId}`}
          className="inline-flex items-center text-primary underline underline-offset-2 phone:min-h-11"
        >
          Choose companies<span className="sr-only"> for {name}</span>
        </Link>
      </div>
    </div>
  );
}
