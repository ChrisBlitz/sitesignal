/**
 * Everything that is waiting for a person, most urgent first. Each says why it
 * stopped and what to do. Pure: the loader gathers, this orders.
 */
export const URGENCY = { now: "Urgent", soon: "Soon", later: "When you can" } as const;
export type Urgency = keyof typeof URGENCY;

export interface Task {
  id: string;
  urgency: Urgency;
  title: string;
  why: string;
  action: string;
  href: string;
  /** What waits on it, when it holds up a customer's report or a guarantee. */
  blocks: string;
}

export interface TaskInput {
  failedStages: { stage: string; detail: string }[];
  pipelineLate: boolean;
  deliveryProblems: string[];
  refundsDue: number;
  billingFlags: number;
  disputes: number;
  matchConflicts: number;
  countyChanges: number;
  leadsToReview: number;
  leadsToApprove: number;
  leadsToMatch: number;
  calls: number;
  identityDecisions: number;
  /** Customers with access who are short of the guarantee with nothing ready. */
  shortCustomers: number;
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

export function tasksFrom(input: TaskInput): Task[] {
  const tasks: Task[] = [];
  const add = (count: number | boolean, task: Omit<Task, "blocks"> & { blocks?: string }) => {
    if (count) tasks.push({ blocks: "", ...task });
  };

  for (const failed of input.failedStages) {
    add(true, {
      id: `stage-${failed.stage}`, urgency: "now", title: `${failed.stage} failed`,
      why: failed.detail || "Every attempt failed.", action: "Read the run and fix the cause", href: "/admin/operations",
    });
  }
  add(input.deliveryProblems.length, {
    id: "delivery", urgency: "now", title: "Report delivery needs you", why: input.deliveryProblems.join(" "),
    action: "Settle or retry the sends", href: "/admin/reports", blocks: "Customer reports",
  });
  add(input.refundsDue, {
    id: "refunds", urgency: "now", title: many(input.refundsDue, "refund to approve", "refunds to approve"),
    why: "A period ended short of the guarantee. Refunds are never sent without your approval.",
    action: "Approve each refund", href: "/admin/billing", blocks: "The guarantee",
  });
  add(input.billingFlags, {
    id: "flags", urgency: "soon", title: many(input.billingFlags, "billing flag", "billing flags"),
    why: "Stripe reported something that is not handled automatically.", action: "Check it in Stripe", href: "/admin/billing",
  });
  add(input.disputes, {
    id: "disputes", urgency: "now", title: many(input.disputes, "disputed lead", "disputed leads"),
    why: "A customer says a delivered lead is wrong. Only you can decide.", action: "Decide each one",
    href: "/admin/disputes", blocks: "The guarantee count",
  });
  add(input.shortCustomers, {
    id: "short", urgency: "soon", title: many(input.shortCustomers, "customer short of six", "customers short of six"),
    why: "Fewer than six leads are delivered or ready this period.", action: "Qualify more leads for them",
    href: "/admin/operations", blocks: "The guarantee",
  });
  add(input.leadsToApprove, {
    id: "approve", urgency: "soon", title: many(input.leadsToApprove, "lead ready to approve", "leads ready to approve"),
    why: "All nine requirements are met. A lead qualifies only when you approve it.", action: "Approve or reject",
    href: "/admin/queue?view=ready", blocks: "Customer reports",
  });
  add(input.leadsToMatch, {
    id: "match", urgency: "soon", title: many(input.leadsToMatch, "lead with an open spot", "leads with an open spot"),
    why: "Automatic matching is off, or a choice is needed.", action: "Assign companies",
    href: "/admin/queue?view=match", blocks: "Customer reports",
  });
  add(input.matchConflicts, {
    id: "conflicts", urgency: "soon", title: many(input.matchConflicts, "matching choice", "matching choices"),
    why: "More companies are eligible than there are spots.", action: "Choose the companies", href: "/admin/operations",
  });
  add(input.leadsToReview, {
    id: "review", urgency: "soon", title: many(input.leadsToReview, "lead with a concern", "leads with a concern"),
    why: "Research disagrees with what the lead says.", action: "Check or correct it", href: "/admin/queue?view=review",
  });
  add(input.calls, {
    id: "calls", urgency: "later", title: many(input.calls, "business to call or email", "businesses to call or email"),
    why: "A published contact exists, but only a real answer verifies it.",
    action: "Call, then record what was said", href: "/admin/operations",
  });
  add(input.identityDecisions, {
    id: "identity", urgency: "later",
    title: many(input.identityDecisions, "location with conflicting sources", "locations with conflicting sources"),
    why: "The evidence does not settle which business is there.", action: "Choose, or leave unknown",
    href: "/admin/auto-research?view=conflicts",
  });
  add(input.countyChanges, {
    id: "county", urgency: "later", title: many(input.countyChanges, "county change to review", "county changes to review"),
    why: "A newer county record differs from the permit held. It is never applied by itself.",
    action: "Review each change", href: "/admin/permits/imports",
  });
  add(input.pipelineLate, {
    id: "late", urgency: "later", title: "The daily run is not running",
    why: "No scheduled run in over a day and a half, so nothing is collected by itself.",
    action: "Set up the schedule (README, “Run the pipeline”)", href: "/admin/operations",
  });

  const order: Urgency[] = ["now", "soon", "later"];
  return tasks.toSorted((a, b) => order.indexOf(a.urgency) - order.indexOf(b.urgency));
}
