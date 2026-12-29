"use server";

import { z } from "zod";
import { contactSchema } from "@/lib/validation/contact-research";
import { loadFindings } from "@/lib/enrichment/report";
import { proposalFor, runResearch } from "@/lib/enrichment/pipeline";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { BAD, FAILED, outcome, type Problem } from "../research/action-results";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/** Researches every candidate permit again against the listings already loaded. Downloads nothing. */
export async function researchAgain(): Promise<Problem | undefined> {
  await requireAdmin();
  const supabase = await createClient();
  try {
    await runResearch(supabase, { today: today() });
  } catch {
    return FAILED;
  }
  return outcome(null, "saved", {});
}

const target = z.object({ permit: z.uuid(), match: z.number().int().min(0).max(50) });

async function chosen(permitId: unknown, index: unknown) {
  const ids = target.safeParse({ permit: permitId, match: index });
  if (!ids.success) return null;
  const supabase = await createClient();
  const [finding] = await loadFindings(supabase, new Date(), ids.data.permit);
  const match = finding?.matches[ids.data.match];
  return finding && match ? { supabase, finding, match } : null;
}

/** An admin settles an exception by listing one of the businesses found. Still only proposed. */
export async function proposeMatch(permitId: unknown, index: unknown): Promise<Problem | undefined> {
  await requireAdmin();
  const found = await chosen(permitId, index);
  if (!found) return BAD;
  const { supabase, finding, match } = found;
  const proposal = proposalFor(
    { grade: "A", served: "unknown", businessName: match.name, reasons: [], matches: [match] },
    { address: finding.address, city: finding.city, zip: "", applicant: "", description: "" },
  )!;
  const added = await supabase.rpc("add_business_candidate", {
    p_permit_id: finding.permitId,
    p_business_id: null as unknown as string,
    p_values: { name: proposal.name, website: proposal.website, role: "unknown" },
  });
  const result = added.data as { status?: string; candidateId?: string } | null;
  if (added.error || result?.status !== "saved") {
    return outcome(added.error, result?.status ?? null, { exists: "That business is already listed for this permit." });
  }
  for (const evidence of proposal.evidence) {
    const saved = await supabase.rpc("add_identity_evidence", {
      p_candidate_id: result.candidateId!,
      p_values: { ...evidence, namesAddress: true },
    });
    if (saved.error || saved.data !== "saved") {
      return { error: "The business was listed, but its evidence wasn't saved. Add it under Lead research." };
    }
  }
  return outcome(null, "saved", {});
}

/**
 * Records a confirmed business's published phone and email as contacts, with
 * where they were seen. They stay unverified: only a lead's verification verifies.
 */
export async function savePublished(permitId: unknown, index: unknown): Promise<Problem | undefined> {
  await requireAdmin();
  const found = await chosen(permitId, index);
  if (!found) return BAD;
  const { supabase, finding, match } = found;
  const candidate = await supabase
    .from("business_candidates")
    .select("business_id, status")
    .eq("id", finding.candidateId ?? "00000000-0000-0000-0000-000000000000")
    .maybeSingle();
  if (candidate.error) return FAILED;
  if (candidate.data?.status !== "confirmed" || match.name !== finding.businessName) {
    return { error: "Confirm this business at the address first, under Lead research." };
  }
  const values = [...match.phones.map((v) => ["phone", v]), ...match.emails.map((v) => ["email", v])];
  let saved = 0;
  for (const [kind, value] of values) {
    const source = match.sources.find((s) => s.facts.includes(kind))!;
    const parsed = contactSchema.safeParse({
      kind,
      value,
      role: "other",
      sourceKind: source.provider === "nppes" ? "public_registry" : "other_public_source",
      sourceUrl: source.url,
      namesLocation: "on",
      observedOn: source.retrievedOn,
    });
    if (!parsed.success) continue;
    const { data, error } = await supabase.rpc("add_business_contact", {
      p_permit_id: finding.permitId,
      p_business_id: candidate.data.business_id,
      p_values: parsed.data,
    });
    if (error) return FAILED;
    if ((data as { status: string }).status === "saved") saved += 1;
  }
  if (!saved) return { error: "Nothing new to record. These are already held for the business." };
  return outcome(null, "saved", {});
}
