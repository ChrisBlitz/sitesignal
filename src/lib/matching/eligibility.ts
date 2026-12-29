import { specialtyFor, type BusinessType } from "@/lib/domain";

/*
 * Who may be given a lead is decided by the database (assign_lead, and
 * matching_companies for the screen). These are its answers, and what the
 * screen says for each.
 */

export const MAX_COMPANIES_PER_LEAD = 3;

const TEXT = {
  lead_not_qualified: "Lead isn't qualified",
  county_not_live: "County isn't live yet",
  duplicate_lead: "Duplicates another lead",
  contact_removed: "A contact on this lead was erased",
  already_assigned: "Already assigned",
  lead_full: "All three spots are taken",
  company_blocked: "Company is blocked",
  setup_incomplete: "Setup isn't finished",
  outside_service_area: "Outside service area",
  no_subscription: "No active subscription",
  subscription_paused: "Subscription is paused",
  wrong_specialty: "Doesn't do this specialty",
  reports_sent: "This period's reports are sent",
} as const;

export type Ineligibility = keyof typeof TEXT;

export const isIneligibility = (value: string): value is Ineligibility => Object.hasOwn(TEXT, value);

/** The one reason shown in place of the Assign button. */
export function ineligibilityText(reason: Ineligibility, businessType: BusinessType): string {
  if (reason !== "wrong_specialty") return TEXT[reason];
  return specialtyFor(businessType) === "medical"
    ? "Doesn't do medical cleaning"
    : "Doesn't do general office cleaning";
}

/** Why an assignment was taken back without anyone asking. */
export const REMOVAL_REASONS: Record<string, string> = {
  lead_incorrect: "the lead was marked incorrect",
  lead_returned: "the lead returned to research",
  company_blocked: "the company was blocked",
  outside_service_area: "the company doesn't serve this county",
  wrong_specialty: "the company doesn't do this specialty",
};
