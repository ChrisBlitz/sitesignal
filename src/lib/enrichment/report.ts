/** What the research screens and the export show. The client is passed in, so row-level security applies. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { nameKey } from "@/lib/identity/duplicates";
import type { Database } from "@/types/database";
import { SERVED, type Served } from "./category";
import { GRADES, type Grade, type Match } from "./grade";

export const VIEWS = {
  ready: "Ready to verify",
  check: "Check the tenant",
  conflicts: "Conflicts",
  unknown: "Unknown",
  not_served: "Not served",
  confirmed: "Confirmed",
  failed: "Failed",
} as const;
export type View = keyof typeof VIEWS;

const STALE_DAYS = 90;
const PAGE = 500;

export interface Finding {
  permitId: string;
  permitNumber: string;
  address: string;
  city: string;
  grade: Grade | null;
  served: Served;
  businessName: string;
  reasons: string[];
  matches: Match[];
  failure: string;
  candidateId: string | null;
  candidateStatus: string | null;
  checkedAt: string;
  confirmed: boolean;
  /** Keys of the business names already listed for the permit, rejected ones included. */
  listed: string[];
  view: View;
  stale: boolean;
}

export function viewOf(row: Pick<Finding, "grade" | "served" | "confirmed">): View {
  if (row.confirmed) return "confirmed";
  if (!row.grade) return "failed";
  if (row.grade === "D") return "unknown";
  if (row.served === "not_served") return "not_served";
  if (row.grade === "A") return "ready";
  // A business of unknown type at an address is not offered as a likely tenant.
  return row.grade === "B" && row.served !== "unknown" ? "check" : "conflicts";
}

export async function loadFindings(supabase: SupabaseClient<Database>, now: Date, permitId?: string): Promise<Finding[]> {
  const all = [];
  for (let from = 0; ; from += PAGE) {
    let query = supabase
      .from("research_findings")
      .select("*, permit:permits!inner(permit_number, address, city, removed_at, identities:business_candidates(id, status, business:businesses(name)))")
      .is("permit.removed_at", null)
      .order("permit_id")
      .range(from, from + PAGE - 1);
    if (permitId) query = query.eq("permit_id", permitId);
    const { data, error } = await query;
    if (error) throw new Error("Could not load the research", { cause: error });
    all.push(...data);
    if (data.length < PAGE) break;
  }
  return all
    .map((row) => {
      const identities = row.permit.identities;
      const finding = {
        permitId: row.permit_id,
        permitNumber: row.permit.permit_number,
        address: row.permit.address,
        city: row.permit.city,
        grade: row.grade as Grade | null,
        served: row.served as Served,
        businessName: row.business_name,
        reasons: row.reasons,
        matches: row.matches as unknown as Match[],
        failure: row.failure,
        candidateId: row.candidate_id,
        candidateStatus: identities.find((i) => i.id === row.candidate_id)?.status ?? null,
        checkedAt: row.checked_at,
        confirmed: identities.some((i) => i.status === "confirmed"),
        listed: identities.flatMap((i) => (i.business ? [nameKey(i.business.name)] : [])),
        stale: now.getTime() - Date.parse(row.checked_at) > STALE_DAYS * 86_400_000,
      };
      // A proposal the admin rejected is not offered again.
      const view = finding.candidateStatus === "rejected" && !finding.confirmed ? "conflicts" : viewOf(finding);
      return { ...finding, view };
    })
    .toSorted((a, b) => (a.grade ?? "Z").localeCompare(b.grade ?? "Z") || a.permitNumber.localeCompare(b.permitNumber));
}

export async function loadRun(supabase: SupabaseClient<Database>) {
  const [run, snapshots] = await Promise.all([
    supabase.from("research_runs").select("*").order("seq", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("source_snapshots").select("*").order("seq", { ascending: false }).limit(20),
  ]);
  if (run.error || snapshots.error) throw new Error("Could not load the research", { cause: run.error ?? snapshots.error });
  const latest = [...new Map(snapshots.data.toReversed().map((s) => [s.provider, s])).values()];
  return { run: run.data, sources: latest.toSorted((a, b) => a.provider.localeCompare(b.provider)) };
}

/** Counts by location (address and suite), which is what a lead is. */
export function summarise(findings: Finding[]) {
  const key = (f: Finding) => `${f.address} ${f.city}`.toLowerCase().replace(/\b(suite|ste\.?|unit)\b\s*:?|#/g, "unit").replace(/[^a-z0-9]+/g, "");
  const places = [...new Map(findings.toReversed().map((f) => [key(f), f])).values()];
  const count = (test: (f: Finding) => boolean) => places.filter(test).length;
  const best = (f: Finding) => f.matches.find((m) => m.name === f.businessName);
  return {
    permits: findings.length,
    locations: places.length,
    withListing: count((f) => f.matches.length > 0),
    matched: count((f) => Boolean(f.businessName)),
    exactSuite: count((f) => best(f)?.unitMatch === "suite"),
    addressOnly: count((f) => f.matches.length > 0 && f.matches.every((m) => m.unitMatch !== "suite")),
    withPhone: count((f) => Boolean(best(f)?.phones.length)),
    withEmail: count((f) => Boolean(best(f)?.emails.length)),
    grades: Object.fromEntries(Object.keys(GRADES).map((g) => [g, count((f) => f.grade === g)])) as Record<Grade, number>,
    views: Object.fromEntries(Object.keys(VIEWS).map((v) => [v, count((f) => f.view === v)])) as Record<View, number>,
    relevant: count((f) => (f.view === "ready" || f.view === "check") && (f.served === "medical" || f.served === "office")),
  };
}

/** A spreadsheet must show a cell, never run it. */
const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export function toCsv(findings: Finding[]): string {
  const header = [
    "Permit number", "Address", "City", "Result", "Grade", "Business type", "Business (not confirmed by a person unless Result says Confirmed)",
    "Published phone (not verified)", "Published email (not verified)", "Website", "Why", "Sources", "Checked",
  ];
  const rows = findings.map((f) => {
    const match = f.matches.find((m) => m.name === f.businessName);
    return [
      f.permitNumber, f.address, f.city, VIEWS[f.view], f.grade ? `${f.grade} ${GRADES[f.grade]}` : "",
      f.grade && f.businessName ? SERVED[f.served] : "", f.businessName || "Unknown",
      match?.phones.join("; ") ?? "", match?.emails.join("; ") ?? "", match?.websites.join("; ") ?? "",
      [...f.reasons, f.failure].filter(Boolean).join(" "),
      match?.sources.map((s) => `${s.url} (${s.provider} ${s.recordId}, release ${s.release}, ${s.license}, read ${s.retrievedOn})`).join("; ") ?? "",
      f.checkedAt.slice(0, 10),
    ];
  });
  return [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
}
