import { createClient } from "@/lib/supabase/server";

/** A qualified lead that still stands, or null. */
export async function getMatchingLead(leadId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leads")
    .select(
      "id, business_name, business_type, updated_at, permit:permits!leads_main_permit_id_fkey(id, city)",
    )
    .eq("id", leadId)
    .not("qualified_at", "is", null)
    .is("invalidated_at", null)
    .maybeSingle();
  if (error) throw new Error("Could not load the lead", { cause: error });
  return data;
}

/** Every company with what stands between it and this lead, and what was taken back. */
export async function getMatching(leadId: string) {
  const supabase = await createClient();
  const [companies, removed] = await Promise.all([
    supabase.rpc("matching_companies", { p_lead_id: leadId }),
    supabase
      .from("assignment_events")
      .select("id, company_id, reason, at")
      .eq("lead_id", leadId)
      .eq("kind", "removed")
      .neq("reason", "removed_by_admin")
      .order("id", { ascending: false })
      .limit(5),
  ]);
  if (companies.error || removed.error) {
    throw new Error("Could not load the companies", { cause: companies.error ?? removed.error });
  }
  // What each company that was sent this lead has done with it. Never their notes.
  const sent = companies.data.flatMap((c) => (c.delivered_at ? [c.assignment_id] : []));
  const events = await supabase
    .from("lead_status_events")
    .select("assignment_id, status")
    .in("assignment_id", sent)
    .order("id");
  if (events.error) throw new Error("Could not load the companies", { cause: events.error });
  const statuses = new Map(events.data.map((e) => [e.assignment_id, e.status]));
  return { companies: companies.data, removed: removed.data, statuses };
}
