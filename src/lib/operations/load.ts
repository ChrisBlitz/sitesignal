import "server-only";
import { adminBilling } from "@/lib/billing/refunds";
import { byLocation, loadOperations } from "@/lib/pipeline/operations";
import { LATE_AFTER_MS, STAGES, type Stage } from "@/lib/pipeline/schedule";
import { getDeliveryAttention } from "@/lib/reports/queries";
import { loadReview } from "@/lib/review/load";
import { viewOf, type View } from "@/lib/review/standing";
import { createClient } from "@/lib/supabase/server";
import { tasksFrom } from "./tasks";

export async function loadTasks(now = new Date()) {
  const supabase = await createClient();
  const [operations, billing, review, delivery, disputes] = await Promise.all([
    loadOperations(supabase, now),
    adminBilling(),
    loadReview(supabase),
    getDeliveryAttention(now),
    supabase.from("lead_disputes").select("id", { count: "exact", head: true }).is("outcome", null),
  ]);
  if (disputes.error) throw new Error("Could not load the disputes", { cause: disputes.error });

  const newest = new Map<string, { outcome: string; detail: string }>();
  for (const step of operations.runs.flatMap((run) => run.steps).toSorted((a, b) => b.id - a.id)) {
    if (!newest.has(step.stage)) newest.set(step.stage, step);
  }
  const scheduled = operations.runs.find((run) => run.trigger === "schedule");
  const places = byLocation(operations.rows);
  const inView = (view: View) => review.filter((lead) => viewOf(lead) === view).length;

  return {
    delivery,
    tasks: tasksFrom({
      failedStages: [...newest]
        .filter(([, step]) => step.outcome === "failed")
        .map(([stage, step]) => ({ stage: STAGES[stage as Stage], detail: step.detail })),
      pipelineLate: !scheduled || now.getTime() - Date.parse(scheduled.started_at) > LATE_AFTER_MS,
      // Shown in its own box above the list.
      deliveryProblems: [],
      refundsDue: billing.due.length,
      billingFlags: billing.flags.length,
      disputes: disputes.count ?? 0,
      matchConflicts: operations.conflicts.length,
      countyChanges: operations.countyChanges,
      leadsToReview: inView("review"),
      leadsToApprove: inView("ready"),
      leadsToMatch: inView("match"),
      calls: places.filter((row) => row.decision === "call").length,
      identityDecisions: places.filter((row) => row.decision === "exception").length,
      shortCustomers: operations.supply.filter((c) => c.delivered_leads + c.ready_leads < 6).length,
    }),
  };
}
