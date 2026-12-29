import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { CompanyMatch, Concern, Facts, ReviewLead } from "./standing";
import type { Requirement } from "@/lib/validation/qualification";

const BATCH = 500;

/**
 * Every lead that still needs someone, or just the one asked for. Worked out by
 * the database each time, so there is nothing to go stale.
 */
export async function loadReview(supabase: SupabaseClient<Database>, leadId?: string) {
  const all: ReviewLead[] = [];
  for (let from = 0; ; from += BATCH) {
    const { data, error } = await supabase
      .rpc("lead_review", leadId ? { p_lead_id: leadId } : {})
      .range(from, from + BATCH - 1);
    if (error) throw new Error("Could not load the work queue", { cause: error });
    all.push(
      ...data.map((row) => ({
        leadId: row.lead_id,
        permitId: row.permit_id,
        qualifiedAt: row.qualified_at,
        version: row.version,
        checked: row.checked,
        missing: row.missing as Requirement["key"][],
        duplicate: row.duplicate,
        countyLive: row.county_live,
        spots: row.spots,
        facts: row.facts as unknown as Facts,
        concerns: row.concerns as unknown as Concern[],
        companies: row.companies as unknown as CompanyMatch[],
      })),
    );
    if (data.length < BATCH) return all;
  }
}
