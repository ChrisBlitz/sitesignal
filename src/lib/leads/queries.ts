import "server-only";
import { createClient } from "@/lib/supabase/server";
import {
  BLANK_DRAFT,
  CONTACT_TYPES,
  DETAIL_KEYS,
  type ContactDraft,
  type DetailSource,
  type LeadDraft,
} from "@/lib/validation/lead";
import type { BusinessType } from "@/lib/domain";
import type { Database } from "@/types/database";

/** Every query runs as the signed-in admin, so row-level security applies. */

export const QUEUE_PER_PAGE = 50;
const OPEN_STATUSES = ["new", "in_research"];

/** Permits still to be researched: New and In research, newest first. */
export async function listQueue(page = 1) {
  const supabase = await createClient();
  const from = (page - 1) * QUEUE_PER_PAGE;
  const { data, count, error } = await supabase
    .from("permits")
    .select(
      "id, permit_number, address, city, project_type, issue_date, research_status, link:lead_permits(lead:leads!lead_permits_lead_id_fkey(business_name))",
      { count: "exact" },
    )
    .is("removed_at", null)
    .in("research_status", OPEN_STATUSES)
    .order("issue_date", { ascending: false })
    .order("permit_number", { ascending: false })
    .order("id")
    .range(from, from + QUEUE_PER_PAGE - 1);
  if (error?.code === "PGRST103") return { rows: [], total: 0 };
  if (error) throw new Error("Could not load the research queue", { cause: error });
  return {
    rows: data.map(({ link, ...permit }) => ({
      ...permit,
      businessName: link?.lead?.business_name ?? "",
    })),
    total: count ?? 0,
  };
}

/** For the sidebar. A failed count hides the number rather than the whole app. */
export async function countQueue(): Promise<number | null> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("permits")
    .select("id", { count: "exact", head: true })
    .is("removed_at", null)
    .in("research_status", OPEN_STATUSES);
  return error ? null : count;
}

type ContactRow = Database["public"]["Tables"]["lead_contacts"]["Row"];
type LeadRow = Database["public"]["Tables"]["leads"]["Row"];
type StoredDetails = Record<string, { value: string; source: DetailSource; verifiedOn?: string }>;

function toDraft(lead: LeadRow, contacts: ContactRow[]): LeadDraft {
  const details = lead.details as StoredDetails;
  const contact = (type: string): ContactDraft => {
    const row = contacts.find((c) => c.type === type);
    return {
      value: row?.value ?? "",
      state: (row?.state ?? "not_researched") as ContactDraft["state"],
      sourceUrl: row?.source_url ?? "",
      confirmation: "keep",
    };
  };
  return {
    businessName: lead.business_name,
    businessType: (lead.business_type ?? "") as BusinessType | "",
    addressConfirmation: lead.address_confirmed_at ? "keep" : "none",
    askForTitle: lead.ask_for_title,
    reason: lead.reason,
    evidenceSource: lead.evidence_source as LeadDraft["evidenceSource"],
    evidenceDetail: lead.evidence_detail,
    evidenceConfirmation: lead.evidence_confirmed_at ? "keep" : "none",
    contacts: { phone: contact("phone"), email: contact("email") },
    details: Object.fromEntries(
      DETAIL_KEYS.map((key) => [
        key,
        details[key]
          ? { value: details[key].value, source: details[key].source }
          : BLANK_DRAFT.details[key],
      ]),
    ) as LeadDraft["details"],
  };
}

/** The lead a permit belongs to, with its contacts and permits. Null if none yet. */
export async function getResearch(permitId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lead_permits")
    .select(
      "lead:leads!lead_permits_lead_id_fkey(*, contacts:lead_contacts(*), assignments:lead_assignments(delivered_at), links:lead_permits!lead_permits_lead_id_fkey(added_at, permit:permits(*, county:counties(name, is_live), authority:permit_authorities(name))))",
    )
    .eq("permit_id", permitId)
    .maybeSingle();
  if (error) throw new Error("Could not load the research", { cause: error });
  if (!data) return null;

  const { contacts, links, assignments, ...lead } = data.lead;
  const details = lead.details as StoredDetails;
  return {
    id: lead.id,
    version: lead.updated_at,
    mainPermitId: lead.main_permit_id,
    /** Sent to a company, so it can be fixed or marked incorrect but not set aside. */
    delivered: assignments.some((a) => a.delivered_at !== null),
    qualifiedAt: lead.qualified_at,
    invalidated: lead.invalidated_at
      ? { at: lead.invalidated_at, reason: lead.invalidated_reason }
      : null,
    draft: toDraft(lead, contacts),
    permits: links
      .toSorted((a, b) => a.added_at.localeCompare(b.added_at))
      .map((link) => link.permit),
    /** When each saved confirmation was made, for display. */
    checked: {
      address: lead.address_confirmed_at,
      evidence: lead.evidence_confirmed_at,
      contacts: Object.fromEntries(
        CONTACT_TYPES.map((type) => [type, contacts.find((c) => c.type === type)?.checked_at ?? null]),
      ),
      details: Object.fromEntries(
        DETAIL_KEYS.map((key) => [key, details[key]?.verifiedOn ?? null]),
      ),
    },
  };
}

export type Research = NonNullable<Awaited<ReturnType<typeof getResearch>>>;

/** Other leads for the same business at the same location as this permit's lead. */
export async function getConflicts(permitId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lead_conflicts", { p_permit_id: permitId });
  if (error) throw new Error("Could not check for duplicate leads", { cause: error });
  return data;
}

/** Leads that may be the same business, and unassigned permits on the same street. */
export async function getSuggestions(permitId: string) {
  const supabase = await createClient();
  const [similar, nearby] = await Promise.all([
    supabase.rpc("similar_leads", { p_permit_id: permitId }),
    supabase.rpc("permits_nearby", { p_permit_id: permitId }),
  ]);
  if (similar.error || nearby.error) {
    throw new Error("Could not load suggestions", { cause: similar.error ?? nearby.error });
  }
  const leads = similar.data;
  const mains = leads.length
    ? await supabase
        .from("leads")
        .select("id, main_permit_id, updated_at")
        .in("id", leads.map((l) => l.lead_id))
    : { data: [], error: null };
  if (mains.error) throw new Error("Could not load suggestions", { cause: mains.error });
  return {
    leads: leads.flatMap((l) => {
      const main = mains.data.find((m) => m.id === l.lead_id);
      return main ? [{ ...l, permitId: main.main_permit_id, version: main.updated_at }] : [];
    }),
    nearby: nearby.data,
  };
}

export const LEADS_PER_PAGE = 50;

const LEAD_ROW =
  "id, business_name, business_type, main_permit_id, updated_at, qualified_at, invalidated_at, invalidated_reason, links:lead_permits!lead_permits_lead_id_fkey(permit:permits(id, permit_number, address, city, county:counties(name, is_live))), assignments:lead_assignments(id)";

/** Qualified leads that still stand, or those marked incorrect. Newest first. */
export async function listQualified({ incorrect = false, page = 1 } = {}) {
  const supabase = await createClient();
  const from = (page - 1) * LEADS_PER_PAGE;
  const query = supabase
    .from("leads")
    .select(LEAD_ROW, { count: "exact" })
    .not("qualified_at", "is", null);
  const { data, count, error } = await (incorrect
    ? query.not("invalidated_at", "is", null).order("invalidated_at", { ascending: false })
    : query.is("invalidated_at", null).order("qualified_at", { ascending: false })
  )
    .order("id")
    .range(from, from + LEADS_PER_PAGE - 1);
  if (error?.code === "PGRST103") return { rows: [], total: 0 };
  if (error) throw new Error("Could not load the qualified leads", { cause: error });
  return {
    rows: data.flatMap(({ links, assignments, ...lead }) => {
      const main = links.find((link) => link.permit.id === lead.main_permit_id)?.permit;
      return main
        ? [{ ...lead, main, permitCount: links.length, spotsUsed: assignments.length }]
        : [];
    }),
    total: count ?? 0,
  };
}

/** Early Watch, the soonest check first. */
export async function listEarlyWatch(page = 1) {
  const supabase = await createClient();
  const from = (page - 1) * LEADS_PER_PAGE;
  const { data, count, error } = await supabase
    .from("early_watch")
    .select(
      "permit_id, waiting_reason, estimated_opening, recheck_on, permit:permits(permit_number, address, city, link:lead_permits(lead:leads!lead_permits_lead_id_fkey(business_name)))",
      { count: "exact" },
    )
    .order("recheck_on")
    .order("permit_id")
    .range(from, from + LEADS_PER_PAGE - 1);
  if (error?.code === "PGRST103") return { rows: [], total: 0 };
  if (error) throw new Error("Could not load Early Watch", { cause: error });
  return { rows: data, total: count ?? 0 };
}

/** For the sidebar. A failed count hides the number rather than the whole app. */
export async function countDecided() {
  const supabase = await createClient();
  const [qualified, waiting] = await Promise.all([
    supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .not("qualified_at", "is", null)
      .is("invalidated_at", null),
    supabase.from("early_watch").select("permit_id", { count: "exact", head: true }),
  ]);
  return {
    qualified: qualified.error ? null : qualified.count,
    earlyWatch: waiting.error ? null : waiting.count,
  };
}

/** Every decision about a lead and its permits, newest first. The ids come from the database. */
export async function listLeadEvents(leadId: string | null, permitIds: string[]) {
  const supabase = await createClient();
  const events = supabase.from("lead_events").select("id, lead_id, kind, reason, actor_email, at");
  // The lead's own decisions, and any made about its permits before they joined it.
  const { data, error } = await (leadId
    ? events.or(`lead_id.eq.${leadId},permit_ids.ov.{${permitIds.join(",")}}`)
    : events.overlaps("permit_ids", permitIds)
  ).order("id", { ascending: false });
  if (error) throw new Error("Could not load the research history", { cause: error });
  return data;
}

/** The Early Watch details held for any of these permits. */
export async function getEarlyWatch(permitIds: string[]) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("early_watch")
    .select("waiting_reason, estimated_opening, recheck_on")
    .in("permit_id", permitIds)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Could not load Early Watch", { cause: error });
  return data;
}
