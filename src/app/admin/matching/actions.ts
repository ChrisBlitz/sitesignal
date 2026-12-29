"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ineligibilityText, isIneligibility } from "@/lib/matching/eligibility";
import { BUSINESS_TYPES, type BusinessType } from "@/lib/domain";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export type MatchResult = { error: string } | { done: "assigned" | "removed" };

const BAD = { error: "Nothing was changed. Reload the page and try again." };
const FAILED = { error: "Nothing was changed. Try again in a minute." };
const STALE = { error: "Nothing was changed. The lead had changed. This page is now up to date." };

const assignment = z.object({
  leadId: z.uuid(),
  companyId: z.uuid(),
  seen: z.iso.datetime({ offset: true }),
  businessType: z.enum(Object.keys(BUSINESS_TYPES) as [BusinessType, ...BusinessType[]]),
});

export async function assignLead(input: unknown): Promise<MatchResult> {
  await requireAdmin();
  const target = assignment.safeParse(input);
  if (!target.success) return BAD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("assign_lead", {
    p_lead_id: target.data.leadId,
    p_company_id: target.data.companyId,
    p_version: target.data.seen,
  });
  if (error) return FAILED;
  // A refusal means the page was behind, so it is redrawn either way.
  revalidatePath("/admin", "layout");
  if (data === "assigned") return { done: "assigned" };
  if (isIneligibility(data)) {
    return { error: `Not assigned: ${ineligibilityText(data, target.data.businessType)}.` };
  }
  return STALE;
}

export async function removeAssignment(input: unknown): Promise<MatchResult> {
  await requireAdmin();
  const target = z.object({ assignmentId: z.uuid() }).safeParse(input);
  if (!target.success) return BAD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remove_assignment", {
    p_assignment_id: target.data.assignmentId,
  });
  if (error) return FAILED;
  revalidatePath("/admin", "layout");
  if (data === "removed") return { done: "removed" };
  if (data === "sending") {
    return { error: "Not removed: it is in a report that is being sent." };
  }
  if (data === "delivered") {
    return { error: "Not removed: it has been sent to this company." };
  }
  return { error: "It had already been removed. This page is now up to date." };
}
