import { createClient } from "@/lib/supabase/server";
import { sentLeadSchema } from "@/lib/customer-leads/sent-lead";

const DECIDED_SHOWN = 20;

/** Every open dispute, oldest first, and the latest decided ones. For admins. */
export async function listDisputes() {
  const supabase = await createClient();
  const [open, decided] = await Promise.all([
    supabase.from("lead_disputes").select("*").is("outcome", null).order("opened_at"),
    supabase
      .from("lead_disputes")
      .select("*")
      .not("outcome", "is", null)
      .order("decided_at", { ascending: false })
      .limit(DECIDED_SHOWN),
  ]);
  if (open.error || decided.error) {
    throw new Error("Could not load the disputes", { cause: open.error ?? decided.error });
  }
  const all = [...open.data, ...decided.data];
  const ids = all.map((d) => d.assignment_id);
  const [assignments, companies, leads, events] = await Promise.all([
    supabase.from("lead_assignments").select("id, delivered, delivered_at").in("id", ids),
    supabase.from("companies").select("id, name").in("id", all.map((d) => d.company_id)),
    supabase
      .from("leads")
      .select("id, main_permit_id, invalidated_at")
      .in("id", all.map((d) => d.lead_id)),
    supabase.from("lead_status_events").select("assignment_id, status").in("assignment_id", ids).order("id"),
  ]);
  const failed = assignments.error ?? companies.error ?? leads.error ?? events.error;
  if (failed) throw new Error("Could not load the disputes", { cause: failed });

  const describe = (dispute: (typeof all)[number]) => {
    const assignment = assignments.data!.find((a) => a.id === dispute.assignment_id);
    // A dispute whose assignment is gone only happens to removed test records.
    if (!assignment?.delivered_at) return [];
    const lead = leads.data!.find((l) => l.id === dispute.lead_id);
    return [
      {
        ...dispute,
        company: companies.data!.find((c) => c.id === dispute.company_id)?.name ?? "",
        sent: sentLeadSchema.parse(assignment.delivered),
        sentAt: assignment.delivered_at,
        permitId: lead?.main_permit_id ?? null,
        incorrect: Boolean(lead?.invalidated_at),
        status: events.data!.findLast((e) => e.assignment_id === dispute.assignment_id)?.status,
      },
    ];
  };
  return { open: open.data.flatMap(describe), decided: decided.data.flatMap(describe) };
}
