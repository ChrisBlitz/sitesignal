"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { emailSettings } from "@/lib/resend/rules";
import { deliver, sendReport, type SendResult } from "@/lib/reports/sending";
import { introSchema, reasonSchema, resolutionSchema } from "@/lib/validation/reports";

export async function saveIntro(input: unknown, values: unknown) {
  await requireAdmin();
  const target = z.object({ companyId: z.uuid(), version: z.int().min(0) }).safeParse(input);
  if (!target.success) return { error: "Nothing was saved. Reload the page and try again." };
  const parsed = introSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_report_intro", {
    p_company_id: target.data.companyId,
    p_version: target.data.version,
    p_intro: parsed.data.intro,
  });
  if (error) return { error: "Nothing was saved. Try again in a minute." };
  if (data === "stale") {
    return {
      error:
        "Nothing was saved. Someone else changed the introduction. Copy yours, reload the page and try again.",
    };
  }
  if (data !== "saved") return { error: "Nothing was saved. That company no longer exists." };
  revalidatePath(`/admin/reports/${target.data.companyId}`);
  return { saved: true };
}

const NOT_SET_UP = { error: "Nothing was sent. Email sending isn't set up on this server." };

/** Sends what the admin was looking at, or nothing if it has changed since. */
export async function send(input: unknown): Promise<SendResult> {
  await requireAdmin();
  const target = z
    .object({ companyId: z.uuid(), fingerprint: z.string().regex(/^[0-9a-f]{32}$/) })
    .safeParse(input);
  if (!target.success) return { error: "Nothing was sent. Reload the page and try again." };
  const settings = emailSettings(process.env);
  if (!settings) return NOT_SET_UP;
  const result = await sendReport(target.data.companyId, target.data.fingerprint, settings);
  revalidatePath("/admin", "layout");
  return result;
}

/** Another attempt at an unconfirmed send, with the same key, so it can't arrive twice. */
export async function retry(input: unknown): Promise<SendResult> {
  await requireAdmin();
  const target = z.object({ sendId: z.uuid() }).safeParse(input);
  if (!target.success) return { error: "Nothing was sent. Reload the page and try again." };
  const settings = emailSettings(process.env);
  if (!settings) return NOT_SET_UP;
  const result = await deliver(target.data.sendId, settings);
  revalidatePath("/admin", "layout");
  return result;
}

export async function resolve(input: unknown, values: unknown) {
  await requireAdmin();
  const target = z.object({ sendId: z.uuid(), sent: z.boolean() }).safeParse(input);
  if (!target.success) return { error: "Nothing was changed. Reload the page and try again." };
  const parsed = resolutionSchema.safeParse(values);
  if (!parsed.success) {
    return {
      error: "Check the fields marked below.",
      fields: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])),
    };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("resolve_send", {
    p_send_id: target.data.sendId,
    p_sent: target.data.sent,
    p_note: parsed.data.note,
    p_evidence: parsed.data.evidence,
  });
  if (error) return { error: "Nothing was changed. Try again in a minute." };
  revalidatePath("/admin", "layout");
  if (data === "busy") return { error: "Nothing was changed. It is being sent right now." };
  if (data === "no_evidence") {
    return { error: "Nothing was changed. The email service hasn't confirmed it accepted this." };
  }
  if (data === "accepted") {
    return { error: "Nothing was changed. The email service has confirmed it accepted this." };
  }
  if (data !== "saved") return { error: "Nothing was changed. It had already been settled." };
  return undefined;
}

const NOT_CHANGED = "Nothing was changed.";

/** The reason given, or what to say about it. */
function reasonFrom(
  values: unknown,
): string | { error: string; fields: Record<string, string> } {
  const parsed = reasonSchema.safeParse(values);
  return parsed.success
    ? parsed.data.reason
    : {
        error: "Check the field marked below.",
        fields: { reason: parsed.error.issues[0].message },
      };
}

/** Turns scheduled delivery on or off for everyone. */
export async function setAutomation(input: unknown, values: unknown) {
  await requireAdmin();
  const target = z.object({ enabled: z.boolean() }).safeParse(input);
  if (!target.success) return { error: `${NOT_CHANGED} Reload the page and try again.` };
  const why = reasonFrom(values);
  if (typeof why !== "string") return why;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_report_automation", {
    p_enabled: target.data.enabled,
    p_reason: why,
  });
  if (error) return { error: `${NOT_CHANGED} Try again in a minute.` };
  revalidatePath("/admin", "layout");
  return undefined;
}

export async function setPause(input: unknown, values: unknown) {
  await requireAdmin();
  const target = z.object({ companyId: z.uuid(), paused: z.boolean() }).safeParse(input);
  if (!target.success) return { error: `${NOT_CHANGED} Reload the page and try again.` };
  const why = reasonFrom(values);
  if (typeof why !== "string") return why;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_report_pause", {
    p_company_id: target.data.companyId,
    p_paused: target.data.paused,
    p_reason: why,
  });
  if (error) return { error: `${NOT_CHANGED} Try again in a minute.` };
  if (data === "gone") return { error: `${NOT_CHANGED} That company no longer exists.` };
  revalidatePath("/admin", "layout");
  return undefined;
}

/** Lets the job try a company again after it gave up. Every sending rule still applies. */
export async function allowRetry(input: unknown) {
  await requireAdmin();
  const target = z.object({ companyId: z.uuid() }).safeParse(input);
  if (!target.success) return { error: `${NOT_CHANGED} Reload the page and try again.` };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("allow_report_retry", {
    p_company_id: target.data.companyId,
  });
  if (error || data !== "saved") return { error: `${NOT_CHANGED} Try again in a minute.` };
  revalidatePath("/admin", "layout");
  return undefined;
}
