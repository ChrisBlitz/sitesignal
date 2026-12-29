"use server";

import { z } from "zod";
import { RECHECK_DAYS } from "@/lib/contacts/status";
import { addDays, dayOf } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { contactSchema, flagSchema, sourceSchema } from "@/lib/validation/contact-research";
import { BAD, fieldProblems, FUTURE, outcome, version, type Problem } from "./action-results";

const REASONS: Record<string, string> = {
  stale: "Nothing was changed. This has changed since you opened it. Reload the page.",
  removed: "Nothing was changed. The permit was removed.",
  unconfirmed: "Nothing was changed. Confirm who is at this address first.",
  exists: "Nothing was changed. That detail is already recorded. Add a source to it instead.",
};
const finish = (failed: unknown, status: string | null) => outcome(failed, status, REASONS);

export async function addContact(
  permitId: unknown,
  businessId: unknown,
  values: unknown,
): Promise<Problem | undefined> {
  await requireAdmin();
  const ids = z.object({ permit: z.uuid(), business: z.uuid() }).safeParse({ permit: permitId, business: businessId });
  const parsed = contactSchema.safeParse(values);
  if (!ids.success) return BAD;
  if (!parsed.success) return fieldProblems(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_business_contact", {
    p_permit_id: ids.data.permit,
    p_business_id: ids.data.business,
    p_values: parsed.data,
  });
  if (error?.code === "23514") return FUTURE;
  return finish(error, (data as { status?: string } | null)?.status ?? null);
}

export async function addSource(
  permitId: unknown,
  contactId: unknown,
  values: unknown,
): Promise<Problem | undefined> {
  await requireAdmin();
  const ids = z.object({ permit: z.uuid(), contact: z.uuid() }).safeParse({ permit: permitId, contact: contactId });
  const parsed = sourceSchema.safeParse(values);
  if (!ids.success) return BAD;
  if (!parsed.success) return fieldProblems(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_contact_source", {
    p_permit_id: ids.data.permit,
    p_contact_id: ids.data.contact,
    p_values: parsed.data,
  });
  if (error?.code === "23514") return FUTURE;
  return finish(error, data);
}

export async function flagContact(
  contactId: unknown,
  seen: unknown,
  values: unknown,
): Promise<Problem | undefined> {
  await requireAdmin();
  const target = z.object({ id: z.uuid(), seen: version }).safeParse({ id: contactId, seen });
  const parsed = flagSchema.safeParse(values);
  if (!target.success) return BAD;
  if (!parsed.success) return fieldProblems(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("flag_contact", {
    p_contact_id: target.data.id,
    p_version: target.data.seen,
    p_flag: parsed.data.flag,
    p_reason: parsed.data.reason,
  });
  return finish(error, data);
}

export async function eraseContact(contactId: unknown, seen: unknown): Promise<Problem | undefined> {
  await requireAdmin();
  const target = z.object({ id: z.uuid(), seen: version }).safeParse({ id: contactId, seen });
  if (!target.success) return BAD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("erase_contact", {
    p_contact_id: target.data.id,
    p_version: target.data.seen,
  });
  return finish(error, data);
}

/** Records that a search found no contact, to be tried again later. */
export async function recordNothingFound(businessId: unknown): Promise<Problem | undefined> {
  await requireAdmin();
  const id = z.uuid().safeParse(businessId);
  if (!id.success) return BAD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_contact_search", {
    p_business_id: id.data,
    p_status: "nothing_found",
    p_recheck_on: addDays(dayOf(new Date()), RECHECK_DAYS),
    p_note: "",
  });
  return finish(error, data);
}
