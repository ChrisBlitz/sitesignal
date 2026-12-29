"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import { dayOf } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { earlyWatchSchema, reasonSchema } from "@/lib/validation/lead";

/** Returned only when nothing was done; success reloads the page. */
export interface DecisionProblem {
  error: string;
  fields?: Record<string, string>;
  otherPermitId?: string;
}

const version = z.iso.datetime({ offset: true });
const permitTarget = z.object({ permitId: z.uuid(), seen: version.nullable() });
const leadTarget = z.object({ permitId: z.uuid(), leadId: z.uuid(), seen: version });

const BAD = { error: "Nothing was changed. Reload the page and try again." };
const FAILED = { error: "Nothing was changed. Try again in a minute." };
const STALE = {
  error: "Nothing was changed. This research has changed since you opened it. Reload the page.",
};
const LOCKED = {
  error: "Nothing was changed. Reload the page to see the status this permit has now.",
};

const SENT = {
  error: "Nothing was changed. This lead has been sent to a company. Reload the page.",
};

function fieldProblems(error: z.ZodError): DecisionProblem {
  return {
    error: "Check the fields marked below.",
    // The first problem with each field is the one to fix first.
    fields: Object.fromEntries(error.issues.toReversed().map((i) => [String(i.path[0]), i.message])),
  };
}

function done(permitId: string, what: string, toList = false): never {
  // The sidebar counts and both lists can all change.
  revalidatePath("/admin", "layout");
  const path = toList
    ? `/admin/leads?done=${what}&permit=${permitId}`
    : `/admin/research/${permitId}?done=${what}`;
  redirect(path, RedirectType.replace);
}

export async function qualifyLead(input: unknown): Promise<DecisionProblem> {
  await requireAdmin();
  const target = leadTarget.safeParse(input);
  if (!target.success) return BAD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("qualify_lead", {
    p_lead_id: target.data.leadId,
    p_version: target.data.seen,
  });
  if (error) return FAILED;

  const result = data as { status: string; leadId?: string };
  if (result.status === "duplicate" || result.status === "duplicate_name") {
    const other = await supabase
      .from("leads")
      .select("main_permit_id")
      .eq("id", result.leadId!)
      .maybeSingle();
    return {
      error:
        result.status === "duplicate"
          ? "Not qualified: there is already a lead for this business at this location."
          : "Not qualified: another lead here may be the same business under another name. If it isn't, mark that checked in the Work queue.",
      otherPermitId: other.data?.main_permit_id,
    };
  }
  if (result.status === "incomplete") {
    return { error: "Not qualified: something is still missing. Reload the page to see what." };
  }
  if (result.status === "stale") return STALE;
  if (result.status !== "qualified") return LOCKED;
  done(target.data.permitId, "qualified");
}

/** `status` is early_watch or not_relevant. */
export async function setAside(
  where: unknown,
  status: unknown,
  values: unknown,
): Promise<DecisionProblem> {
  await requireAdmin();
  const target = permitTarget.safeParse(where);
  const kind = z.enum(["early_watch", "not_relevant"]).safeParse(status);
  if (!target.success || !kind.success) return BAD;
  const schema =
    kind.data === "early_watch" ? earlyWatchSchema(dayOf(new Date())) : reasonSchema;
  const parsed = schema.safeParse(values);
  if (!parsed.success) return fieldProblems(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_research_aside", {
    p_permit_id: target.data.permitId,
    // The generated type leaves out that the function accepts no version.
    p_version: target.data.seen as string,
    p_status: kind.data,
    p_values: parsed.data,
  });
  if (error) return FAILED;
  if (data === "stale") return STALE;
  if (data === "delivered") return SENT;
  if (data !== "saved") return LOCKED;
  done(target.data.permitId, kind.data);
}

/** A qualified lead needs a reason; the database insists on it. */
export async function reopenResearch(where: unknown, values: unknown): Promise<DecisionProblem> {
  await requireAdmin();
  const target = permitTarget.safeParse(where);
  const parsed = z
    .object({ reason: z.string().trim().max(500, "Use 500 characters or fewer.").default("") })
    .safeParse(values);
  if (!target.success) return BAD;
  if (!parsed.success) return fieldProblems(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reopen_research", {
    p_permit_id: target.data.permitId,
    p_version: target.data.seen as string,
    p_reason: parsed.data.reason,
  });
  if (error?.code === "23514") {
    return { error: "Check the fields marked below.", fields: { reason: "Give a reason." } };
  }
  if (error) return FAILED;
  if (data === "stale") return STALE;
  if (data === "delivered") return SENT;
  if (data !== "saved") return LOCKED;
  done(target.data.permitId, "reopened");
}

export async function markIncorrect(
  where: unknown,
  values: unknown,
  from: unknown,
): Promise<DecisionProblem> {
  await requireAdmin();
  const target = leadTarget.safeParse(where);
  if (!target.success) return BAD;
  const parsed = reasonSchema.safeParse(values);
  if (!parsed.success) return fieldProblems(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_lead_incorrect", {
    p_lead_id: target.data.leadId,
    p_version: target.data.seen,
    p_reason: parsed.data.reason,
  });
  if (error) return FAILED;
  if (data !== "saved") return STALE;
  done(target.data.permitId, "incorrect", from === "list");
}
