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
      "lead:leads!lead_permits_lead_id_fkey(*, contacts:lead_contacts(*), links:lead_permits!lead_permits_lead_id_fkey(added_at, permit:permits(*, county:counties(name, is_live), authority:permit_authorities(name))))",
    )
    .eq("permit_id", permitId)
    .maybeSingle();
  if (error) throw new Error("Could not load the research", { cause: error });
  if (!data) return null;

  const { contacts, links, ...lead } = data.lead;
  const details = lead.details as StoredDetails;
  return {
    id: lead.id,
    version: lead.updated_at,
    mainPermitId: lead.main_permit_id,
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
