/**
 * Reads recorded contacts and works out what each is worth. The client is passed
 * in, so row-level security applies: only admins see any of it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { dayOf, type Day } from "@/lib/dates";
import { nameKey } from "@/lib/identity/duplicates";
import { addressKey } from "@/lib/identity/support";
import { contactKey, contactStatus, queueOrder, type ContactKind, type ContactStatus, type Flag } from "./status";

type Client = SupabaseClient<Database>;

interface LeadValue {
  leadId: string;
  name: string;
  permitId: string;
  kind: "phone" | "email";
  value: string;
  state: string;
}

/** A business and every record merged with it. */
export interface Group {
  rootId: string;
  ids: string[];
  names: string[];
}

const CONFIRMED_ROLES = ["occupant", "owner"];

async function confirmedPlaces(supabase: Client) {
  const { data, error } = await supabase
    .from("business_candidates")
    .select("id, business_id, decided_at, business:businesses(name, merged_into_id), permit:permits!inner(id, permit_number, address, city)")
    .eq("status", "confirmed")
    .in("role", CONFIRMED_ROLES)
    .is("permit.removed_at", null)
    .order("decided_at")
    .order("id")
    .limit(1000);
  if (error) throw new Error("Could not load confirmed businesses", { cause: error });
  return data;
}

/** The contacts of each business group, as they apply at one permit's location. */
export async function loadContacts(supabase: Client, permitId: string, groups: Group[]) {
  const ids = groups.flatMap((g) => g.ids);
  if (!ids.length) return new Map<string, BusinessContacts>();
  const [context, contacts, research, places] = await Promise.all([
    supabase.rpc("contact_context", { p_permit_id: permitId }),
    supabase
      .from("business_contacts")
      .select("*, sources:contact_sources(*, permit:permits(address, city))")
      .in("business_id", ids)
      .is("erased_at", null)
      .order("created_at")
      .order("id"),
    supabase.from("contact_research").select("*").in("business_id", ids),
    confirmedPlaces(supabase),
  ]);
  const failed = context.error ?? contacts.error ?? research.error;
  if (failed) throw new Error("Could not load contacts", { cause: failed });
  const here = context.data as unknown as { permits: string[]; onLeads: LeadValue[] };
  const today = dayOf(new Date());

  return new Map(
    groups.map((group) => {
      const names = new Set(group.names.map(nameKey));
      const severalLocations = places.some(
        (p) => group.ids.includes(p.business_id) && !here.permits.includes(p.permit.id),
      );
      const rows = contacts.data!.filter(
        (c) => group.ids.includes(c.business_id) && (!c.permit_id || here.permits.includes(c.permit_id)),
      );
      const list = rows.map((contact) => {
        const kind = contact.kind as ContactKind;
        const key = contactKey(kind, contact.value);
        const same = here.onLeads.filter((v) => v.kind === kind && contactKey(v.kind, v.value) === key);
        const mine = same.filter((v) => names.has(nameKey(v.name)));
        const sources = contact.sources
          .toSorted((a, b) => b.observed_on.localeCompare(a.observed_on) || b.added_at.localeCompare(a.added_at))
          .map((s) => ({ ...s, current_address: addressKey(s.permit!.address, s.permit!.city) }));
        return {
          ...contact,
          kind,
          sources,
          ...contactStatus({
            kind,
            flag: contact.flag as Flag,
            sources,
            severalLocations,
            onLead: mine.some((v) => v.state === "failed")
              ? "failed"
              : mine.some((v) => v.state === "verified")
                ? "verified"
                : null,
            today,
          }),
          person: rows.find((r) => r.id === contact.person_id)?.value ?? null,
          /** Leads here that already hold this value for this business. */
          onLeads: mine,
          /** The same value under another business name here. */
          otherName: same.find((v) => !names.has(nameKey(v.name))) ?? null,
        };
      });
      const latest = research
        .data!.filter((r) => group.ids.includes(r.business_id))
        .toSorted((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      return [group.rootId, { contacts: list, research: latest ?? null }] as const;
    }),
  );
}

export interface BusinessContacts {
  contacts: ContactRow[];
  research: Database["public"]["Tables"]["contact_research"]["Row"] | null;
}

export type ContactRow = Database["public"]["Tables"]["business_contacts"]["Row"] & {
  kind: ContactKind;
  status: ContactStatus;
  why: string;
  person: string | null;
  sources: (Database["public"]["Tables"]["contact_sources"]["Row"] & { current_address: string })[];
  onLeads: LeadValue[];
  otherName: LeadValue | null;
};

/** Confirmed businesses waiting for contact research, in the order to do them. */
export async function loadContactQueue(supabase: Client, today: Day = dayOf(new Date())) {
  const [places, research, held] = await Promise.all([
    confirmedPlaces(supabase),
    supabase.from("contact_research").select("*").limit(1000),
    supabase
      .from("business_contacts")
      .select("business_id")
      .is("erased_at", null)
      .in("flag", ["none", "needs_review", "do_not_contact"])
      .limit(5000),
  ]);
  const failed = research.error ?? held.error;
  if (failed) throw new Error("Could not load the contact queue", { cause: failed });
  const withContacts = new Set(held.data!.map((c) => c.business_id));
  const businesses = new Map<string, { rootId: string; name: string; confirmedAt: string; place: (typeof places)[number]; memberIds: Set<string> }>();
  for (const place of places) {
    const rootId = place.business!.merged_into_id ?? place.business_id;
    const found = businesses.get(rootId);
    if (found) found.memberIds.add(place.business_id);
    else {
      businesses.set(rootId, {
        rootId,
        name: place.business!.name,
        confirmedAt: place.decided_at ?? "",
        place,
        memberIds: new Set([rootId, place.business_id]),
      });
    }
  }
  return queueOrder(
    [...businesses.values()].map((business) => ({
      ...business,
      hasContacts: [...business.memberIds].some((id) => withContacts.has(id)),
      research:
        research.data!
          .filter((r) => business.memberIds.has(r.business_id))
          .toSorted((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null,
    })),
    today,
  );
}
