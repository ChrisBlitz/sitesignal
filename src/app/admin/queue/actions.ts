"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ineligibilityText, isIneligibility } from "@/lib/matching/eligibility";
import { BUSINESS_TYPES, type BusinessType } from "@/lib/domain";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { BAD, FAILED, version, type Problem } from "../research/action-results";

export type QueueResult = Problem | undefined;

const CHANGED = {
  error: "Nothing was changed. This lead had changed. The page is now up to date.",
};
const REVIEW = {
  error: "Nothing was changed. Something needs review first. The page is now up to date.",
};

/** Whatever happened, the page is redrawn from the database. */
const redraw = () => revalidatePath("/admin", "layout");

export async function approveLead(input: unknown): Promise<QueueResult> {
  await requireAdmin();
  const target = z.object({ leadId: z.uuid(), seen: version, checked: version }).safeParse(input);
  if (!target.success) return BAD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("approve_lead", {
    p_lead_id: target.data.leadId,
    p_version: target.data.seen,
    p_checked: target.data.checked,
  });
  if (error) return FAILED;
  redraw();
  const { status } = data as { status: string };
  if (status === "qualified") return;
  if (status === "review") return REVIEW;
  if (status === "duplicate") return { error: "Not qualified: this duplicates another lead." };
  if (status === "incomplete") return { error: "Not qualified: a requirement is no longer met." };
  return CHANGED;
}

const assignment = z.object({
  leadId: z.uuid(),
  seen: version,
  companyIds: z.array(z.uuid()).min(1).max(3),
  businessType: z.enum(Object.keys(BUSINESS_TYPES) as [BusinessType, ...BusinessType[]]),
});

export async function assignCompanies(input: unknown): Promise<QueueResult> {
  await requireAdmin();
  const target = assignment.safeParse(input);
  if (!target.success) return BAD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("assign_companies", {
    p_lead_id: target.data.leadId,
    p_version: target.data.seen,
    p_companies: target.data.companyIds,
  });
  if (error) return FAILED;
  redraw();
  if (data === "assigned") return;
  if (data === "review") return REVIEW;
  if (isIneligibility(data)) {
    return { error: `Nobody was assigned: ${ineligibilityText(data, target.data.businessType)}.` };
  }
  return CHANGED;
}

const review = z.object({
  leadId: z.uuid(),
  kind: z.string().max(40),
  signature: z.string().max(200),
  note: z.string().trim().min(1, "Say what you checked.").max(500, "Use 500 characters or fewer."),
});

export async function reviewConcern(input: unknown): Promise<QueueResult> {
  await requireAdmin();
  const target = review.safeParse(input);
  if (!target.success) {
    const note = target.error.issues.find((i) => i.path[0] === "note");
    return note
      ? { error: "Check the fields marked below.", fields: { note: note.message } }
      : BAD;
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("review_concern", {
    p_lead_id: target.data.leadId,
    p_kind: target.data.kind,
    p_signature: target.data.signature,
    p_note: target.data.note,
  });
  if (error) return FAILED;
  redraw();
  if (data !== "saved") return CHANGED;
}
