"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { leadSchema } from "@/lib/validation/lead";

const version = z.iso.datetime({ offset: true });

export interface SaveProblem {
  error: string;
  /** Where the lead that already covers this business can be opened. */
  otherPermitId?: string;
}

const STALE =
  "Not saved. Someone else changed this research, or its permit was corrected. Reload the page to see it as it is now.";
const DUPLICATE =
  "there is already a lead for this business at this location.";
const REFUSED =
  "Not saved. The database refused an entry. Reload the page and check the confirmations.";
const LOCKED =
  "Not saved. This permit can no longer be researched: it was removed or its status changed.";

/**
 * `seen` is the lead's version when the form was opened, or null when the permit
 * had no lead. Who confirmed something, and when, is set by the database.
 */
export async function saveResearch(
  permitId: unknown,
  seen: unknown,
  input: unknown,
): Promise<SaveProblem> {
  await requireAdmin();
  const target = z.object({ permitId: z.uuid(), seen: version.nullable() }).safeParse({ permitId, seen });
  const draft = leadSchema.safeParse(input);
  if (!target.success || !draft.success) return { error: "Check the form and try again." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_research", {
    p_permit_id: target.data.permitId,
    // The generated type leaves out that the function accepts no version.
    p_version: target.data.seen as string,
    p_values: draft.data,
  });
  // The database also refuses these itself, for instance when two saves cross.
  if (error?.code === "23505") return { error: `Not saved: ${DUPLICATE}` };
  if (error?.code === "23514") return { error: REFUSED };
  if (error) return { error: "Couldn't save the draft. Try again in a minute." };

  const result = data as { status: string; leadId?: string };
  if (result.status === "duplicate") {
    const other = await supabase
      .from("leads")
      .select("main_permit_id")
      .eq("id", result.leadId!)
      .maybeSingle();
    return {
      error: `Not saved: ${DUPLICATE} Add this permit to that lead instead.`,
      otherPermitId: other.data?.main_permit_id,
    };
  }
  if (result.status === "stale") return { error: STALE };
  if (result.status !== "saved") return { error: LOCKED };

  // The sidebar shows the queue count, and the permit's status may have changed.
  revalidatePath("/admin", "layout");
  redirect(`/admin/research/${target.data.permitId}?saved=1`, RedirectType.replace);
}

const groupSchema = z.object({
  action: z.enum(["attach", "detach", "main"]),
  leadId: z.uuid(),
  version,
  permitId: z.uuid(),
  /** The status of a decided lead, as the admin was shown it when confirming. */
  confirmedStatus: z.enum(["qualified", "early_watch", "not_relevant", "incorrect"]).optional(),
  /** The workspace to return to. */
  viewPermitId: z.uuid(),
});

const GROUP_FUNCTIONS = {
  attach: "attach_permit",
  detach: "detach_permit",
  main: "set_main_permit",
} as const;

/** Adds a permit to a lead, takes one out, or chooses the main one. */
export async function changeGroup(input: unknown): Promise<SaveProblem> {
  await requireAdmin();
  const parsed = groupSchema.safeParse(input);
  if (!parsed.success) return { error: "Nothing was changed. Reload the page and try again." };
  const { action, leadId, version: seen, permitId, viewPermitId, confirmedStatus } = parsed.data;

  const supabase = await createClient();
  const target = { p_lead_id: leadId, p_version: seen, p_permit_id: permitId };
  const { data, error } =
    action === "attach"
      ? await supabase.rpc("attach_permit", { ...target, p_confirmed_status: confirmedStatus })
      : await supabase.rpc(GROUP_FUNCTIONS[action], target);
  if (data === "duplicate" || error?.code === "23505") {
    return { error: `Nothing was changed: ${DUPLICATE}` };
  }
  if (error) return { error: "Nothing was changed. Try again in a minute." };
  if (data === "stale") {
    return { error: "Nothing was changed. This lead has changed since you opened it. Reload the page." };
  }
  if (data === "other_location") {
    return { error: "Nothing was changed. A different location needs its own lead." };
  }
  if (data === "confirm") {
    return { error: "Nothing was changed. This lead's status has changed. Reload the page." };
  }
  if (data !== "saved") {
    return { error: "Nothing was changed. That permit can't be moved: reload the page to see where it is." };
  }

  revalidatePath("/admin", "layout");
  redirect(`/admin/research/${viewPermitId}?grouped=1`, RedirectType.replace);
}
