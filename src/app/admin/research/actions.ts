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
  if (error) return { error: "Couldn't save the draft. Try again in a minute." };

  const result = data as { status: string; leadId?: string };
  if (result.status === "duplicate") {
    const other = await supabase
      .from("leads")
      .select("main_permit_id")
      .eq("id", result.leadId!)
      .maybeSingle();
    return {
      error:
        "Not saved. There is already a lead for this business at this address. Add this permit to that lead instead.",
      otherPermitId: other.data?.main_permit_id,
    };
  }
  if (result.status === "stale") return { error: STALE };
  if (result.status !== "saved") return { error: LOCKED };

  // The sidebar shows the queue count, and the permit's status may have changed.
  revalidatePath("/admin", "layout");
  redirect(`/admin/research/${target.data.permitId}?saved=1`, RedirectType.replace);
}
