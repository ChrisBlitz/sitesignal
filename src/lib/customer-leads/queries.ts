import { createClient } from "@/lib/supabase/server";
import type { LeadStatus } from "@/lib/ui/statuses";
import { containsPattern } from "@/lib/validation/permit";
import type { LeadFilters } from "./filters";
import { sentLeadSchema } from "./sent-lead";

export const CUSTOMER_LEADS_PER_PAGE = 50;

/** Every county named on a sent lead, and when the first was sent. */
export async function getLeadSummary() {
  const supabase = await createClient();
  const [first, counties] = await Promise.all([
    supabase
      .rpc("my_leads", undefined, { count: "exact" })
      .select("delivered_at")
      .order("delivered_at")
      .limit(1),
    supabase.from("counties").select("name").eq("is_live", true).order("name"),
  ]);
  if (first.error || counties.error) {
    throw new Error("Could not load your leads", { cause: first.error ?? counties.error });
  }
  return {
    total: first.count ?? 0,
    since: first.data[0]?.delivered_at ?? null,
    counties: counties.data.map((c) => c.name),
  };
}

export async function listMyLeads(filters: LeadFilters) {
  const supabase = await createClient();
  const from = (filters.page - 1) * CUSTOMER_LEADS_PER_PAGE;
  let query = supabase
    .rpc("my_leads", undefined, { count: "exact" })
    .select(
      "id, incorrect, business_name, business_type, project_type, city, county, issue_date, has_phone, has_email, has_name, status, dispute_outcome",
    )
    .order("issue_date", { ascending: false })
    .order("id");
  if (filters.q) query = query.ilike("search_text", containsPattern(filters.q));
  if (filters.county) query = query.eq("county", filters.county);
  if (filters.type) query = query.eq("business_type", filters.type);
  if (filters.project) query = query.eq("project_type", filters.project);
  if (filters.status) query = query.eq("status", filters.status);
  const { data, count, error } = await query.range(from, from + CUSTOMER_LEADS_PER_PAGE - 1);
  if (error?.code === "PGRST103") return { rows: [], total: 0, pastEnd: true };
  if (error) throw new Error("Could not load your leads", { cause: error });
  return { rows: data, total: count ?? 0, pastEnd: false };
}

/** One sent lead of this company's, with its notes, or null. */
export async function getMyLead(id: string) {
  const supabase = await createClient();
  const [found, notes] = await Promise.all([
    supabase
      .rpc("my_leads")
      .select(
        "id, incorrect, lead, status, dispute_outcome, dispute_reason, dispute_message, dispute_opened_at, dispute_until, can_dispute",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("lead_notes")
      .select("id, body, at")
      .eq("assignment_id", id)
      .order("id", { ascending: false }),
  ]);
  if (found.error || notes.error) {
    throw new Error("Could not load the lead", { cause: found.error ?? notes.error });
  }
  const data = found.data;
  if (!data) return null;
  return {
    id: data.id,
    incorrect: data.incorrect,
    lead: sentLeadSchema.parse(data.lead),
    status: data.status as LeadStatus,
    dispute: data.dispute_outcome
      ? {
          outcome: data.dispute_outcome as "open" | "confirmed" | "rejected",
          reason: data.dispute_reason,
          message: data.dispute_message,
          openedAt: data.dispute_opened_at,
        }
      : null,
    canDispute: data.can_dispute,
    disputeUntil: data.dispute_until,
    notes: notes.data,
  };
}
