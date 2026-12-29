"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCustomer } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/ui/statuses";
import { noteSchema, disputeSchema } from "@/lib/validation/outreach";

const id = z.uuid();
const status = z.enum(Object.keys(LEAD_STATUSES) as [LeadStatus, ...LeadStatus[]]);
const FAILED = "Nothing was saved. Try again in a minute.";

export type StatusResult = { current: LeadStatus; error?: string } | { error: string };

export async function setLeadStatus(input: unknown): Promise<StatusResult> {
  await requireCustomer();
  const parsed = z.object({ id, from: status, to: status }).safeParse(input);
  if (!parsed.success) return { error: FAILED };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_lead_status", {
    p_id: parsed.data.id,
    p_from: parsed.data.from,
    p_to: parsed.data.to,
  });
  if (error) return { error: FAILED };
  const result = data as { result: string; current?: LeadStatus };
  if (!result.current) return { error: "This lead is no longer available." };
  revalidatePath("/leads", "layout");
  return result.result === "saved"
    ? { current: result.current }
    : {
        current: result.current,
        error: "Nothing was saved: the status had changed elsewhere. This is the current one.",
      };
}

export async function addNote(leadId: unknown, values: unknown): Promise<{ error?: string }> {
  await requireCustomer();
  const target = id.safeParse(leadId);
  const parsed = noteSchema.safeParse(values);
  if (!target.success) return { error: FAILED };
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_lead_note", {
    p_id: target.data,
    p_body: parsed.data.body,
  });
  if (error || data !== "saved") return { error: FAILED };
  revalidatePath(`/leads/${target.data}`);
  return {};
}

export async function openDispute(leadId: unknown, values: unknown) {
  await requireCustomer();
  const target = id.safeParse(leadId);
  const parsed = disputeSchema.safeParse(values);
  if (!target.success) return { error: FAILED };
  if (!parsed.success) {
    return {
      error: "Check the fields marked below.",
      fields: { reason: parsed.error.issues[0].message },
    };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("open_dispute", {
    p_id: target.data,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: FAILED };
  revalidatePath("/leads", "layout");
  if (data === "closed") return { error: "The 14 days for reporting this lead have passed." };
  if (data === "incorrect") return { error: "This lead is already marked incorrect." };
  if (data !== "opened" && data !== "exists") return { error: FAILED };
  return undefined;
}
