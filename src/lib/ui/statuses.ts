export type MarkShape = "hollow" | "half" | "solid" | "dashed";
export type MarkTone = "neutral" | "navy" | "teal" | "success" | "warning" | "error";

export interface MarkStyle {
  label: string;
  shape: MarkShape;
  tone: MarkTone;
}

/** Outreach statuses, in the order the handoff gives them. */
export const LEAD_STATUSES = {
  not_contacted: { label: "Not contacted", shape: "hollow", tone: "neutral" },
  contacted: { label: "Contacted", shape: "half", tone: "navy" },
  responded: { label: "Responded", shape: "solid", tone: "navy" },
  interested: { label: "Interested", shape: "half", tone: "teal" },
  quote_requested: { label: "Quote requested", shape: "solid", tone: "teal" },
  won: { label: "Won", shape: "solid", tone: "success" },
  lost: { label: "Lost", shape: "hollow", tone: "error" },
  not_a_fit: { label: "Not a fit", shape: "dashed", tone: "neutral" },
} as const satisfies Record<string, MarkStyle>;

export const RESEARCH_STATUSES = {
  new: { label: "New", shape: "hollow", tone: "neutral" },
  in_research: { label: "In research", shape: "half", tone: "navy" },
  qualified: { label: "Qualified", shape: "solid", tone: "teal" },
  early_watch: { label: "Early Watch", shape: "solid", tone: "warning" },
  not_relevant: { label: "Not relevant", shape: "dashed", tone: "neutral" },
} as const satisfies Record<string, MarkStyle>;

export type LeadStatus = keyof typeof LEAD_STATUSES;
export type ResearchStatus = keyof typeof RESEARCH_STATUSES;

/** What a permit shows as. A lead marked incorrect is never shown as qualified. */
export const PERMIT_STATUSES = {
  ...RESEARCH_STATUSES,
  incorrect: { label: "Incorrect", shape: "dashed", tone: "error" },
} as const satisfies Record<string, MarkStyle>;

export type PermitStatus = keyof typeof PERMIT_STATUSES;

/** What a company shows as, worked out by the database. */
export const ACCOUNT_STATUSES = {
  blocked: { label: "Blocked", shape: "dashed", tone: "error" },
  setup_incomplete: { label: "Setup incomplete", shape: "dashed", tone: "neutral" },
  waitlist: { label: "Waitlist", shape: "solid", tone: "warning" },
  no_subscription: { label: "No subscription", shape: "hollow", tone: "neutral" },
  active: { label: "Active", shape: "solid", tone: "success" },
  payment_overdue: { label: "Payment overdue", shape: "half", tone: "warning" },
  paused: { label: "Paused", shape: "hollow", tone: "error" },
} as const satisfies Record<string, MarkStyle>;

export type AccountStatus = keyof typeof ACCOUNT_STATUSES;

export const REPORT_STATUSES = {
  delivered: { label: "Delivered", shape: "solid", tone: "success" },
  scheduled: { label: "Scheduled", shape: "dashed", tone: "neutral" },
  /** It is in the account; only the email didn't arrive. */
  emailProblem: { label: "Email not delivered", shape: "half", tone: "warning" },
} as const satisfies Record<string, MarkStyle>;

/** What a customer is told about their own subscription. */
export const SUBSCRIPTION_STATUSES = {
  active: { label: "Subscription active", shape: "solid", tone: "success" },
  grace: { label: "Payment overdue", shape: "half", tone: "warning" },
  paused: { label: "Subscription paused", shape: "hollow", tone: "error" },
  none: { label: "No subscription", shape: "hollow", tone: "neutral" },
  on_hold: { label: "On hold", shape: "dashed", tone: "error" },
} as const satisfies Record<string, MarkStyle>;

export const PAYMENT_STATUSES = {
  paid: { label: "Paid", shape: "solid", tone: "success" },
  open: { label: "Unpaid", shape: "half", tone: "warning" },
  void: { label: "Cancelled", shape: "dashed", tone: "neutral" },
  refunded: { label: "Refunded", shape: "solid", tone: "navy" },
} as const satisfies Record<string, MarkStyle>;

/** A guarantee refund, as an admin reads it. */
export const REFUND_STATUSES = {
  approved: { label: "Not sent yet", shape: "half", tone: "warning" },
  pending: { label: "On its way", shape: "half", tone: "navy" },
  succeeded: { label: "Refunded", shape: "solid", tone: "success" },
  failed: { label: "Failed", shape: "dashed", tone: "error" },
  settled: { label: "Settled by hand", shape: "solid", tone: "neutral" },
  by_hand: { label: "Refunded in Stripe", shape: "solid", tone: "navy" },
} as const satisfies Record<string, MarkStyle>;

export type RefundStatus = keyof typeof REFUND_STATUSES;

/** The same, as the customer is told. */
export const CUSTOMER_REFUND_STATUSES: Record<RefundStatus, MarkStyle> = {
  approved: { label: "On its way", shape: "half", tone: "navy" },
  pending: { label: "On its way", shape: "half", tone: "navy" },
  succeeded: { label: "Refunded", shape: "solid", tone: "success" },
  failed: { label: "Delayed", shape: "half", tone: "warning" },
  settled: { label: "Settled", shape: "solid", tone: "neutral" },
  by_hand: { label: "Refunded", shape: "solid", tone: "success" },
};

/** Where a business identity stands. Separate from a verified contact and a qualified lead. */
export const IDENTITY_STATUSES = {
  proposed: { label: "Proposed", shape: "hollow", tone: "neutral" },
  needs_research: { label: "Needs research", shape: "half", tone: "warning" },
  confirmed: { label: "Identity confirmed", shape: "solid", tone: "success" },
  rejected: { label: "Rejected", shape: "dashed", tone: "neutral" },
} as const satisfies Record<string, MarkStyle>;

export type IdentityStatus = keyof typeof IDENTITY_STATUSES;

/** A recorded contact. Only "Human verified" means a person confirmed it. */
export const CONTACT_STATUSES = {
  discovered: { label: "Discovered", shape: "hollow", tone: "neutral" },
  supported: { label: "Source-supported", shape: "half", tone: "teal" },
  needs_review: { label: "Needs review", shape: "half", tone: "warning" },
  verified: { label: "Human verified", shape: "solid", tone: "success" },
  outdated: { label: "Out of date", shape: "dashed", tone: "neutral" },
  rejected: { label: "Rejected", shape: "dashed", tone: "neutral" },
  do_not_contact: { label: "Do not contact", shape: "solid", tone: "error" },
} as const satisfies Record<string, MarkStyle>;
