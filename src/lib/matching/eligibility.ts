import { REPORTS_PER_PERIOD } from "@/lib/billing/plan";
import { receivesService, type Access } from "@/lib/billing/subscription";
import { specialtyFor, type BusinessType, type Specialty } from "@/lib/domain";

export const MAX_COMPANIES_PER_LEAD = 3;

export interface MatchLead {
  businessType: BusinessType;
  countyId: string;
  /** Leads from a county that has not launched are never assigned. */
  countyLive: boolean;
  qualified: boolean;
  invalidated: boolean;
  /** Companies that already hold one of the spots. */
  assignedCompanyIds: string[];
}

export interface MatchCompany {
  id: string;
  countyIds: string[];
  specialties: Specialty[];
  access: Access;
  /** Reports already sent in the company's current billing period. */
  reportsSentThisPeriod: number;
}

export type Ineligibility =
  | "lead_not_qualified"
  | "county_not_live"
  | "already_assigned"
  | "lead_full"
  | "outside_service_area"
  | "no_subscription"
  | "wrong_specialty"
  | "reports_sent";

/** The one reason shown in place of the Assign button, or null when allowed. */
export function ineligibility(lead: MatchLead, company: MatchCompany): Ineligibility | null {
  if (!lead.qualified || lead.invalidated) return "lead_not_qualified";
  if (!lead.countyLive) return "county_not_live";
  if (lead.assignedCompanyIds.includes(company.id)) return "already_assigned";
  if (lead.assignedCompanyIds.length >= MAX_COMPANIES_PER_LEAD) return "lead_full";
  if (!company.countyIds.includes(lead.countyId)) return "outside_service_area";
  if (!receivesService(company.access)) return "no_subscription";
  if (!company.specialties.includes(specialtyFor(lead.businessType))) return "wrong_specialty";
  if (company.reportsSentThisPeriod >= REPORTS_PER_PERIOD) return "reports_sent";
  return null;
}

export function ineligibilityText(reason: Ineligibility, lead: Pick<MatchLead, "businessType">): string {
  const text: Record<Ineligibility, string> = {
    lead_not_qualified: "Lead isn't qualified",
    county_not_live: "County isn't live yet",
    already_assigned: "Already assigned",
    lead_full: "All three spots are taken",
    outside_service_area: "Outside service area",
    no_subscription: "Subscription is paused",
    wrong_specialty:
      specialtyFor(lead.businessType) === "medical"
        ? "Doesn't do medical cleaning"
        : "Doesn't do general office cleaning",
    reports_sent: "Both reports are sent",
  };
  return text[reason];
}
