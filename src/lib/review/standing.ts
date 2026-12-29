/**
 * Where a lead stands in the work queue, and what backs each requirement. Which
 * requirements are met, and who may receive a lead, are the database's answers
 * (lead_review); this only arranges them.
 */
import { dayOf, formatDay } from "@/lib/dates";
import { BUSINESS_TYPES, PROJECT_TYPES, type BusinessType, type ProjectType } from "@/lib/domain";
import type { Ineligibility } from "@/lib/matching/eligibility";
import { EVIDENCE_SOURCES, type EvidenceSource } from "@/lib/validation/lead";
import { qualificationChecklist, type Requirement } from "@/lib/validation/qualification";

export interface Concern {
  kind: string;
  signature: string;
  detail: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  note: string | null;
}

export interface Facts {
  businessName: string;
  businessType: BusinessType | null;
  address: string;
  city: string;
  projectType: ProjectType;
  issueDate: string;
  permitNumber: string;
  addressAt: string | null;
  addressBy: string | null;
  reason: string;
  evidenceSource: string;
  evidenceDetail: string;
  evidenceAt: string | null;
  evidenceBy: string | null;
  askFor: string;
  contacts: { type: "phone" | "email"; value: string; state: string; at: string | null; by: string | null }[];
}

export interface CompanyMatch {
  company_id: string;
  name: string;
  counties: string[];
  specialties: string[];
  problem: Ineligibility | null;
  assignment_id: string | null;
  delivered_at: string | null;
  delivered_leads: number;
  waiting_leads: number;
  days_left: number | null;
}

export interface ReviewLead {
  leadId: string;
  permitId: string;
  qualifiedAt: string | null;
  /** The lead's updated_at, and the newest change to its permits. */
  version: string;
  checked: string;
  missing: Requirement["key"][];
  duplicate: boolean;
  countyLive: boolean;
  spots: number;
  facts: Facts;
  concerns: Concern[];
  /** Filled only for a qualified lead with a spot open. */
  companies: CompanyMatch[];
}

export const VIEWS = {
  review: "Needs review",
  ready: "Ready to approve",
  match: "Waiting for companies",
  missing: "Missing information",
} as const;

export type View = keyof typeof VIEWS;

export const openConcerns = (lead: ReviewLead) => lead.concerns.filter((c) => !c.reviewedAt);

/** The one list a lead is shown in, or none when nothing is left to do. */
export function viewOf(lead: ReviewLead): View | null {
  if (openConcerns(lead).length || lead.duplicate) return "review";
  if (!lead.qualifiedAt) return lead.missing.length ? "missing" : "ready";
  return lead.spots < 3 ? "match" : null;
}

export type Standing = "qualified" | "awaiting_review" | "not_qualified";

/** Ready but not approved is still awaiting review: only an admin qualifies. */
export function standingOf(lead: ReviewLead): Standing {
  if (lead.qualifiedAt) return "qualified";
  return lead.missing.length || lead.duplicate ? "not_qualified" : "awaiting_review";
}

/**
 * Which of the eligible companies to suggest for the open spots: fewest leads
 * this period first, then the period ending soonest. A suggestion only.
 */
export function suggest(lead: ReviewLead): CompanyMatch[] {
  const eligible = lead.companies.filter((c) => !c.problem);
  return eligible
    .toSorted(
      (a, b) =>
        a.delivered_leads + a.waiting_leads - (b.delivered_leads + b.waiting_leads) ||
        (a.days_left ?? Infinity) - (b.days_left ?? Infinity) ||
        a.name.localeCompare(b.name) ||
        a.company_id.localeCompare(b.company_id),
    )
    .slice(0, Math.max(0, 3 - lead.spots));
}

const BLANK = {
  businessName: "",
  businessType: null,
  address: "",
  addressConfirmed: false,
  projectType: null,
  permitIssueDate: null,
  permitNumber: "",
  opportunity: { reason: "", evidenceSource: "", evidenceDetail: "", confirmed: false },
  contacts: [],
  askForTitle: "",
};

const made = (what: string, at: string | null, by: string | null) =>
  at ? `${what} ${formatDay(dayOf(new Date(at)))}${by ? ` by ${by}` : ""}` : "Not confirmed";

export interface Checked extends Requirement {
  /** What is on the lead now, met or not. */
  evidence: string;
}

/** The nine, met as the database says, each with what backs it. */
export function requirements(lead: ReviewLead): Checked[] {
  const f = lead.facts;
  const verified = f.contacts.filter((c) => c.state === "verified");
  const source = EVIDENCE_SOURCES[f.evidenceSource as EvidenceSource] ?? "";
  const evidence: Record<Requirement["key"], string> = {
    business: f.businessName,
    businessType: f.businessType ? BUSINESS_TYPES[f.businessType] : "",
    address: `${f.address}, ${f.city}. ${made("Confirmed", f.addressAt, f.addressBy)}`,
    projectType: `${PROJECT_TYPES[f.projectType]} (permit)`,
    issueDate: `${formatDay(f.issueDate)} (permit)`,
    permitNumber: f.permitNumber,
    opportunity: [f.reason, source, f.evidenceDetail, made("Confirmed", f.evidenceAt, f.evidenceBy)]
      .filter(Boolean)
      // Typed text often ends in its own full stop.
      .map((part) => part.replace(/[.\s]+$/, ""))
      .join(". "),
    contact: verified.length
      ? verified
          .map(
            (c) =>
              `${c.value}, ${made(c.type === "phone" ? "verified by phone call" : "verified by email reply", c.at, c.by)}`,
          )
          .join("; ")
      : "No verified phone or email",
    askFor: f.askFor,
  };
  return qualificationChecklist(BLANK).map(({ key, label, hint }) => {
    const met = !lead.missing.includes(key);
    return {
      key,
      label,
      met,
      // The blank checklist's hint is the first step; once something is there, the next one.
      hint: met ? undefined : key === "opportunity" && f.reason ? "Add evidence and confirm it" : hint,
      evidence: evidence[key] || "Nothing yet",
    };
  });
}
