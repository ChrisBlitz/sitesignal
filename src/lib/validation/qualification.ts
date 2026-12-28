import type { BusinessType, ProjectType } from "@/lib/domain";
import { isDay } from "@/lib/dates";
import { isBlank } from "./text";
import { isWorkingContact, unverified, type Contact } from "./contact";

export interface CleaningOpportunity {
  reason: string;
  evidenceSource: string;
  evidenceDetail: string;
  /** A researcher's confirmation that the evidence supports the reason. */
  confirmed: boolean;
}

export interface QualificationInput {
  businessName: string;
  businessType: BusinessType | null;
  address: string;
  addressConfirmed: boolean;
  projectType: ProjectType | null;
  permitIssueDate: string | null;
  permitNumber: string;
  opportunity: CleaningOpportunity;
  contacts: Contact[];
  askForTitle: string;
}

export interface Requirement {
  key:
    | "business"
    | "businessType"
    | "address"
    | "projectType"
    | "issueDate"
    | "permitNumber"
    | "opportunity"
    | "contact"
    | "askFor";
  label: string;
  met: boolean;
  /** What is still needed, shown only while the requirement is open. */
  hint?: string;
}

const filled = (value: string) => !isBlank(value);

function opportunityHint({ reason, evidenceSource, evidenceDetail, confirmed }: CleaningOpportunity) {
  if (!filled(reason)) return "Say why this business may need cleaning";
  if (!filled(evidenceSource) || !filled(evidenceDetail)) return "Add the evidence behind the reason";
  if (!confirmed) return "Confirm the evidence supports the reason";
  return undefined;
}

/**
 * The nine requirements from handoff section 3. Optional details such as a
 * person's name are deliberately not inputs, so they can never block.
 * There is no minimum length for any text.
 */
export function qualificationChecklist(input: QualificationInput): Requirement[] {
  const item = (key: Requirement["key"], label: string, met: boolean, hint: string): Requirement =>
    met ? { key, label, met } : { key, label, met, hint };
  const opportunity = opportunityHint(input.opportunity);

  return [
    item("business", "Identifiable business", filled(input.businessName), "Add the business name"),
    item("businessType", "Business type", input.businessType !== null, "Choose a business type"),
    item(
      "address",
      "Address",
      filled(input.address) && input.addressConfirmed,
      "Confirm this business is at the address",
    ),
    item("projectType", "Project type", input.projectType !== null, "Choose a project type"),
    item(
      "issueDate",
      "Permit issue date",
      input.permitIssueDate !== null && isDay(input.permitIssueDate),
      "Add the issue date",
    ),
    item("permitNumber", "Permit number", filled(input.permitNumber), "Add the permit number"),
    item("opportunity", "Plausible cleaning opportunity", !opportunity, opportunity ?? ""),
    item(
      "contact",
      "Working business contact",
      input.contacts.some(isWorkingContact),
      "Confirm it works",
    ),
    item("askFor", "Someone to ask for", filled(input.askForTitle), "A job title is enough"),
  ];
}

export function canQualify(input: QualificationInput): boolean {
  return qualificationChecklist(input).every((requirement) => requirement.met);
}

/** Editing the reason or the evidence clears the researcher's confirmation. */
export function editOpportunity(
  current: CleaningOpportunity,
  change: Partial<Omit<CleaningOpportunity, "confirmed">>,
): CleaningOpportunity {
  const next = { ...current, ...change };
  const edited =
    next.reason !== current.reason ||
    next.evidenceSource !== current.evidenceSource ||
    next.evidenceDetail !== current.evidenceDetail;
  return edited ? { ...next, confirmed: false } : next;
}

const sameName = (a: string, b: string) => {
  const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  return key(a) === key(b);
};

/**
 * A different business name means nothing checked so far is known to be about
 * this business: the address, every contact and the evidence need checking
 * again. Fixing only capitals or spacing changes nothing else.
 */
export function withBusinessName(input: QualificationInput, businessName: string): QualificationInput {
  if (sameName(input.businessName, businessName)) return { ...input, businessName };
  return {
    ...input,
    businessName,
    addressConfirmed: false,
    contacts: input.contacts.map(unverified),
    opportunity: { ...input.opportunity, confirmed: false },
  };
}
