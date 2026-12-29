/**
 * Reads what is known about who occupies a permit's address. The client is passed
 * in, so every query is held to row-level security: only admins see any of it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { duplicatePairs, nameKey, type Business } from "./duplicates";
import { applicantHint, namesInDescription } from "./suggest";
import { supportLevel, type Role } from "./support";

type Client = SupabaseClient<Database>;

interface Context {
  address: string;
  hasUnit: boolean;
  applicantCompany: string;
  applicantAddresses: number;
  leads: { leadId: string; name: string; permitId: string }[];
  businesses: { businessId: string }[];
}

export interface Suggestion {
  name: string;
  why: string;
  role: Role;
  /** Set when the business is already recorded. */
  businessId: string | null;
}

async function allBusinesses(supabase: Client) {
  const { data, error } = await supabase.from("businesses").select("*").order("name").order("id").limit(1000);
  if (error) throw new Error("Could not load businesses", { cause: error });
  return data;
}

const namesOf = (b: Business) => [b.name, b.legal_name, ...b.other_names].filter(Boolean);

export async function loadPermitIdentity(
  supabase: Client,
  permit: { id: string; description: string },
  currentLeadId: string | null,
) {
  const [context, candidates, businesses, events] = await Promise.all([
    supabase.rpc("identity_context", { p_permit_id: permit.id }),
    supabase
      .from("business_candidates")
      .select("*, evidence:candidate_evidence(*)")
      .eq("permit_id", permit.id)
      .order("created_at")
      .order("id"),
    allBusinesses(supabase),
    supabase
      .from("identity_events")
      .select("id, kind, note, actor_email, at, business_id")
      .eq("permit_id", permit.id)
      .order("id", { ascending: false })
      .limit(50),
  ]);
  if (context.error || candidates.error || events.error) {
    throw new Error("Could not load the business identity", {
      cause: context.error ?? candidates.error ?? events.error,
    });
  }
  const known = context.data as unknown as Context;
  const byId = new Map(businesses.map((b) => [b.id, b]));
  const rootOf = (id: string) => byId.get(id)?.merged_into_id ?? id;
  const group = (id: string) => businesses.filter((b) => b.id === rootOf(id) || b.merged_into_id === rootOf(id));

  const rows = candidates.data.map((candidate) => {
    const business = byId.get(candidate.business_id)!;
    const keys = new Set(group(business.id).flatMap(namesOf).map(nameKey));
    return {
      ...candidate,
      business,
      mergedInto: business.merged_into_id ? byId.get(business.merged_into_id)! : null,
      group: {
        rootId: rootOf(business.id),
        ids: group(business.id).map((b) => b.id),
        names: group(business.id).flatMap(namesOf),
      },
      evidence: candidate.evidence
        .toSorted((a, b) => a.added_at.localeCompare(b.added_at))
        .map((e) => ({ ...e, stale: e.checked_address !== known.address })),
      support: supportLevel(candidate.evidence, known.address, known.hasUnit),
      /** A lead already held here for this business, under any of its names. */
      lead: known.leads.find((l) => l.leadId !== currentLeadId && keys.has(nameKey(l.name))) ?? null,
    };
  });

  // Suggestions, leaving out names already listed for this permit.
  const listed = new Set(rows.flatMap((row) => group(row.business_id).flatMap(namesOf)).map(nameKey));
  const here = [...new Set(known.businesses.map((b) => rootOf(b.businessId)))].flatMap((id) => byId.get(id) ?? []);
  const found: Suggestion[] = [
    ...here.map((b) => ({ name: b.name, why: "Recorded for another permit at this location.", role: "unknown" as const, businessId: b.id })),
    ...known.leads.map((l) => ({ name: l.name, why: "There is a lead for it at this location.", role: "unknown" as const, businessId: null })),
    ...namesInDescription(permit.description).map((name) => ({ name, why: "Named in the permit's description. That doesn't show it occupies the address.", role: "unknown" as const, businessId: null })),
    ...(known.applicantCompany
      ? [{ name: known.applicantCompany, ...applicantHint(known.applicantCompany, known.applicantAddresses), businessId: null }]
      : []),
  ];
  const suggestions = found.filter((s) => {
    const key = nameKey(s.name);
    if (listed.has(key)) return false;
    listed.add(key);
    return true;
  });

  return {
    address: known.address,
    hasUnit: known.hasUnit,
    candidates: rows,
    suggestions,
    businesses: businesses.filter((b) => !b.merged_into_id).map((b) => ({ id: b.id, name: b.name })),
    events: events.data.map((e) => ({ ...e, business: e.business_id ? (byId.get(e.business_id)?.name ?? "") : "" })),
  };
}

export type PermitIdentity = Awaited<ReturnType<typeof loadPermitIdentity>>;

/** Everything waiting for a decision across permits. */
export async function loadIdentityReview(supabase: Client) {
  const [open, businesses, shared, different, overlaps] = await Promise.all([
    supabase
      .from("business_candidates")
      .select("id, status, business:businesses(name), permit:permits!inner(id, permit_number, address, city)")
      .in("status", ["proposed", "needs_research"])
      .is("permit.removed_at", null)
      .order("created_at")
      .order("id")
      .limit(200),
    allBusinesses(supabase),
    supabase.rpc("identity_shared_locations"),
    supabase.from("identity_events").select("business_id, snapshot").eq("kind", "marked_different").limit(1000),
    supabase.rpc("identity_lead_overlaps"),
  ]);
  const failed = open.error ?? shared.error ?? different.error ?? overlaps.error;
  if (failed) throw new Error("Could not load the identity review", { cause: failed });
  const byId = new Map(businesses.map((b) => [b.id, b]));
  return {
    open: open.data!,
    pairs: duplicatePairs(
      businesses,
      shared.data!.map((row) => [row.first_id, row.second_id]),
      different.data!.map((row) => [row.business_id!, (row.snapshot as { other: string }).other]),
    ),
    merged: businesses.flatMap((b) =>
      b.merged_into_id ? [{ id: b.id, name: b.name, into: byId.get(b.merged_into_id)?.name ?? "" }] : [],
    ),
    overlaps: overlaps.data!,
  };
}
