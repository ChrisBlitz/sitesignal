/** What the Operations screen shows. The client is passed in, so row-level security applies. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { periodDays } from "@/lib/billing/summary";
import { loadFindings, loadRun } from "@/lib/enrichment/report";
import { EXCLUSIONS } from "@/lib/permits/classify";
import { loadOpportunities } from "@/lib/permits/opportunity";
import { assessOccupancy, type Occupancy } from "@/lib/research/occupancy";
import type { Database } from "@/types/database";
import { evaluate, type Decision, type Evaluation } from "./evaluate";
import { STAGES, type Stage } from "./schedule";

const PAGE = 500;
type Client = SupabaseClient<Database>;

export interface Opportunity extends Evaluation {
  permitId: string;
  permitNumber: string;
  address: string;
  city: string;
  businessName: string;
  phone: string;
  month: string;
  occupancy: Occupancy;
}

/** Every permit held, with how far it gets without a person. */
export async function loadEvaluations(supabase: Client, now = new Date()): Promise<Opportunity[]> {
  const [permits, findings, links] = await Promise.all([
    loadOpportunities(supabase),
    loadFindings(supabase, now),
    (async () => {
      const all = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("lead_permits")
          .select("permit_id, lead:leads!lead_permits_lead_id_fkey(qualified_at, invalidated_at)")
          .order("permit_id")
          .range(from, from + PAGE - 1);
        if (error) throw new Error("Could not load the leads", { cause: error });
        all.push(...data);
        if (data.length < PAGE) return all;
      }
    })(),
  ]);
  const byPermit = new Map(findings.map((f) => [f.permitId, f]));
  const qualified = new Set(
    links.filter((l) => l.lead?.qualified_at && !l.lead.invalidated_at).map((l) => l.permit_id),
  );
  return permits.map((permit) => {
    const found = byPermit.get(permit.id);
    const match = found?.matches.find((m) => m.name === found.businessName);
    const excluded = permit.opportunity.exclusion;
    const occupancy = assessOccupancy(found?.grade ?? null, match).status;
    return {
      permitId: permit.id,
      permitNumber: permit.permit_number,
      address: permit.address,
      city: permit.city,
      month: permit.issue_date.slice(0, 7),
      businessName: permit.businessName || found?.businessName || "",
      phone: match?.phones[0] ?? "",
      occupancy,
      ...evaluate({
        permitNumber: permit.permit_number,
        address: permit.address,
        projectType: permit.project_type,
        issueDate: permit.issue_date,
        excluded: excluded ? `${EXCLUSIONS[excluded]}.` : null,
        notRelevant: permit.research_status === "not_relevant",
        qualified: qualified.has(permit.id),
        confirmed: permit.identity === "confirmed",
        finding: found
          ? {
              grade: found.grade,
              served: found.served,
              businessName: found.businessName,
              phone: match?.phones[0] ?? "",
              email: match?.emails[0] ?? "",
              failed: Boolean(found.failure),
              outdated: occupancy === "outdated",
              sources: new Set(match?.sources.map((s) => s.origin)).size,
              countyAtSuite: Boolean(match?.countyAccount && match.unitMatch === "suite"),
            }
          : null,
      }),
    };
  });
}

/** One row a location (address and suite), its furthest permit standing for it. */
export function byLocation(rows: Opportunity[]): Opportunity[] {
  const rank: Decision[] = ["rejected", "waiting", "exception", "call", "qualified"];
  // Between permits with the same outcome, the better evidenced one, whatever order they come in.
  const weight = (row: Opportunity) => rank.indexOf(row.decision) * 10 + Object.values(row.support).filter(Boolean).length;
  const places = new Map<string, Opportunity>();
  for (const row of rows) {
    const place = `${row.address}|${row.city}`.toLowerCase().replace(/\s+/g, " ");
    const held = places.get(place);
    if (!held || weight(row) > weight(held) || (weight(row) === weight(held) && row.month > held.month)) places.set(place, row);
  }
  return [...places.values()];
}

/** Supply by the month the permit was issued, newest first. Loudoun is the only county collected. */
export function monthlySupply(rows: Opportunity[]) {
  return [...Map.groupBy(byLocation(rows), (row) => row.month)]
    .toSorted(([a], [b]) => b.localeCompare(a))
    .map(([month, group]) => {
      const count = (test: (row: Opportunity) => boolean) => group.filter(test).length;
      return {
        month,
        locations: group.length,
        relevant: count((row) => row.decision !== "rejected"),
        identified: count((row) => row.support.identified),
        identity: count((row) => row.support.identity),
        occupancy: count((row) => row.support.occupancy),
        contact: count((row) => row.support.contact),
        call: count((row) => row.decision === "call"),
        qualified: count((row) => row.decision === "qualified"),
      };
    });
}

export function countDecisions(rows: Opportunity[]) {
  const count = (test: (row: Opportunity) => boolean) => rows.filter(test).length;
  const of = (decision: Decision) => count((row) => row.decision === decision);
  return {
    permits: rows.length,
    qualified: of("qualified"),
    call: of("call"),
    exception: of("exception"),
    waiting: of("waiting"),
    rejected: of("rejected"),
    identified: count((row) => Boolean(row.businessName)),
    contacts: count((row) => Boolean(row.phone)),
    publishedOnly: count((row) => row.publishedOnly),
  };
}

export async function loadOperations(supabase: Client, now = new Date()) {
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const [rows, research, settings, runs, steps, monthSteps, companies, conflicts, changes, assignments, sends] =
    await Promise.all([
      loadEvaluations(supabase, now),
      loadRun(supabase),
      supabase.from("pipeline_settings").select("*").single(),
      supabase.from("pipeline_runs").select("*, steps:pipeline_steps(*)").order("seq", { ascending: false }).limit(10),
      // The newest successful step of each stage.
      Promise.all(
        (Object.keys(STAGES) as Stage[]).map((stage) =>
          supabase
            .from("pipeline_steps")
            .select("stage, at, counts")
            .eq("stage", stage)
            .eq("outcome", "ok")
            .order("id", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ),
      ),
      supabase.from("pipeline_steps").select("duration_ms").gte("at", month).limit(1000),
      supabase.rpc("report_companies", {}),
      supabase.rpc("match_conflicts"),
      supabase
        .from("county_permit_records")
        .select("id", { count: "exact", head: true })
        .eq("needs_review", true)
        .is("reviewed_at", null),
      supabase.from("lead_assignments").select("id", { count: "exact", head: true }),
      supabase.from("report_sends").select("id", { count: "exact", head: true }).eq("status", "sent"),
    ]);
  const failed = [settings, runs, monthSteps, companies, conflicts, changes, assignments, sends, ...steps].find(
    (result) => result.error,
  );
  if (failed || !settings.data) throw new Error("Could not load operations", { cause: failed?.error });

  const lastOk = Object.fromEntries(
    steps.flatMap(({ data }) => (data ? [[data.stage, data.at]] : [])),
  ) as Partial<Record<Stage, string>>;
  return {
    rows,
    counts: countDecisions(rows),
    months: monthlySupply(rows),
    research,
    matching: settings.data,
    runs: runs.data ?? [],
    lastOk,
    conflicts: conflicts.data ?? [],
    countyChanges: changes.count ?? 0,
    assignments: assignments.count ?? 0,
    reportsSent: sends.count ?? 0,
    minutesThisMonth: Math.ceil((monthSteps.data ?? []).reduce((sum, s) => sum + s.duration_ms, 0) / 60_000),
    supply: (companies.data ?? [])
      .filter((c) => !c.blocked && (c.access === "active" || c.access === "grace"))
      .map((c) => ({
        ...c,
        period: c.period_starts_at && c.period_ends_at ? periodDays(c.period_starts_at, c.period_ends_at) : null,
      })),
  };
}
