/**
 * Permits with their classification, worked out when read and never stored.
 * The client is passed in, so every query is still held to row-level security.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProjectType } from "@/lib/domain";
import { namesInDescription } from "@/lib/identity/suggest";
import type { Database } from "@/types/database";
import { classifyPermit, PERMIT_CLASSES, type PermitClass } from "./classify";

const BATCH = 500;

export interface CountyRecord {
  seq: number;
  needs_review: boolean;
  reviewed_at: string | null;
  record: unknown;
}

/** Classifies a permit as it is held, with the county's last settled row for what the permit lacks. */
export function opportunityFor(
  permit: { project_type: string; address: string; description: string },
  records: CountyRecord[],
) {
  const newestFirst = records.toSorted((a, b) => b.seq - a.seq);
  const settled = newestFirst.find((r) => !r.needs_review || r.reviewed_at);
  const county = (settled?.record ?? {}) as Record<string, string>;
  return {
    ...classifyPermit({
      projectType: permit.project_type as ProjectType,
      address: permit.address,
      description: permit.description,
      structureType: county["Structure Type"],
      squareFeet: county["Permit Square Feet"],
    }),
    /** A newer county row nobody has looked at. */
    countyChanged: newestFirst.some((r) => r.needs_review && !r.reviewed_at),
  };
}

export type Opportunity = ReturnType<typeof opportunityFor>;

/** The furthest any candidate has got. A rejected one alone says nothing. */
export function identityOf(statuses: string[]) {
  return (["confirmed", "needs_research", "proposed"] as const).find((s) => statuses.includes(s)) ?? null;
}

/** Every permit held, or only those in these research statuses. */
export async function loadOpportunities(supabase: SupabaseClient<Database>, statuses?: string[]) {
  const load = async (from: number) => {
    let query = supabase
      .from("permits")
      .select(
        "id, permit_number, address, city, project_type, issue_date, description, research_status, records:county_permit_records(seq, needs_review, reviewed_at, record), link:lead_permits(lead:leads!lead_permits_lead_id_fkey(business_name)), identities:business_candidates(status)",
      )
      .is("removed_at", null)
      .order("id")
      .range(from, from + BATCH - 1);
    if (statuses) query = query.in("research_status", statuses);
    const { data, error } = await query;
    if (error) throw new Error("Could not load permits to classify", { cause: error });
    return data;
  };
  const all: Awaited<ReturnType<typeof load>> = [];
  for (let from = 0; ; from += BATCH) {
    const batch = await load(from);
    all.push(...batch);
    if (batch.length < BATCH) break;
  }
  return all.map(({ records, link, description, identities, ...permit }) => ({
    ...permit,
    identity: identityOf(identities.map((i) => i.status)),
    businessName: link?.lead?.business_name ?? "",
    /** A name the permit's own words suggest. Never an identification. */
    named: namesInDescription(description)[0] ?? "",
    opportunity: opportunityFor({ ...permit, description }, records),
  }));
}

export type OpportunityRow = Awaited<ReturnType<typeof loadOpportunities>>[number];

/**
 * What to do next, and how soon. This orders work only: it says nothing about
 * whether a lead qualifies or anyone could receive it.
 */
export const PRIORITY_POINTS = { confirmed: 30, named: 20 } as const;

type Researched = Pick<OpportunityRow, "businessName" | "identity" | "research_status" | "named" | "opportunity">;

export function researchPriority(row: Researched): number {
  const known =
    row.identity === "confirmed" ? PRIORITY_POINTS.confirmed : row.named ? PRIORITY_POINTS.named : 0;
  return (row.opportunity.score ?? -1) + known;
}

export function nextStep(row: Researched): string {
  if (row.research_status === "early_watch") return "Recheck when its date comes";
  if (row.identity === "confirmed") {
    return row.research_status === "in_research" ? "Verify the contact, then finish the lead" : "Find a contact";
  }
  if (row.identity) return "Confirm the business";
  // A lead already names it, though no identity research backs the name.
  if (row.businessName) return "Check the business, then verify a contact";
  return row.named ? `Check the name in the permit: ${row.named}` : "Find who occupies the address";
}

export const SHOW_OPTIONS = {
  ...PERMIT_CLASSES,
  all: "All, including excluded",
} as const;

export interface QueueFilters {
  /** Empty means everything worth a look. */
  show: keyof typeof SHOW_OPTIONS | "";
  sort: "score" | "date";
  page: number;
}

export function parseQueueFilters(params: Record<string, string | string[] | undefined>): QueueFilters {
  const show = typeof params.show === "string" && Object.hasOwn(SHOW_OPTIONS, params.show) ? params.show : "";
  const page = Number(params.page);
  return {
    show: show as QueueFilters["show"],
    sort: params.sort === "date" ? "date" : "score",
    page: Number.isInteger(page) && page > 1 && page <= 100_000 ? page : 1,
  };
}

/** Excluded permits are left out unless asked for. One already being researched always shows. */
export function selectQueue(rows: OpportunityRow[], { show, sort }: Omit<QueueFilters, "page">) {
  const kept = rows.filter((row) => {
    if (show === "all") return true;
    if (show) return row.opportunity.class === show;
    return row.opportunity.class !== "excluded" || row.research_status !== "new";
  });
  const newest = (a: OpportunityRow, b: OpportunityRow) =>
    b.issue_date.localeCompare(a.issue_date) ||
    b.permit_number.localeCompare(a.permit_number) ||
    a.id.localeCompare(b.id);
  return kept.toSorted(
    sort === "date"
      ? newest
      : (a, b) => researchPriority(b) - researchPriority(a) || newest(a, b),
  );
}

type Counts = Record<PermitClass, number>;
export interface Group extends Counts {
  label: string;
  total: number;
}

const tally = (label: string, rows: OpportunityRow[]): Group => ({
  label,
  total: rows.length,
  ...(Object.fromEntries(
    Object.keys(PERMIT_CLASSES).map((kind) => [
      kind,
      rows.filter((row) => row.opportunity.class === kind).length,
    ]),
  ) as Counts),
});

const addresses = (rows: OpportunityRow[]) =>
  new Set(rows.map((row) => `${row.address}|${row.city}`.toLowerCase().replace(/\s+/g, " "))).size;

export function summarise(rows: OpportunityRow[]) {
  const grouped = (key: (row: OpportunityRow) => string) =>
    [...Map.groupBy(rows, key)].toSorted(([a], [b]) => a.localeCompare(b));
  const toResearch = rows.filter((row) => row.opportunity.class !== "excluded");
  return {
    all: tally("All permits", rows),
    addresses: addresses(rows),
    toResearch: toResearch.length,
    toResearchAddresses: addresses(toResearch),
    byMonth: grouped((row) => row.issue_date.slice(0, 7)).map(([month, group]) => tally(month, group)),
    byType: grouped((row) => row.project_type).map(([type, group]) => tally(type, group)),
    exclusions: [...Map.groupBy(rows.filter((r) => r.opportunity.exclusion), (r) => r.opportunity.exclusion!)]
      .map(([reason, group]) => ({ reason, count: group.length }))
      .toSorted((a, b) => b.count - a.count),
  };
}
