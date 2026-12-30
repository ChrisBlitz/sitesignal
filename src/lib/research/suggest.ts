/**
 * What can be filled into the lead form from research, so nobody types it. It
 * states only what a record holds, confirms nothing and verifies no contact.
 */
import type { Served } from "@/lib/enrichment/category";
import { PROVIDERS, type Grade, type Match } from "@/lib/enrichment/grade";
import { PROJECT_TYPES, type BusinessType, type ProjectType } from "@/lib/domain";
import { formatDay } from "@/lib/dates";
import { assessOccupancy, type Occupancy } from "./occupancy";

export interface Suggestion {
  businessName: string;
  businessType: BusinessType | "";
  askForTitle: string;
  reason: string;
  evidenceDetail: string;
  phone: string;
  phoneSource: string;
  email: string;
  emailSource: string;
  occupancy: Occupancy;
  occupancyReasons: string[];
  /** Why it should be read with care. Empty when the evidence is strong. */
  cautions: string[];
}

const WORK: Record<ProjectType, string> = {
  tenant_improvement: "work to fit out a tenant space",
  new_construction: "new construction",
  interior_alteration: "interior alterations",
  change_of_use: "a change of use",
  occupancy_only: "a new occupancy",
};

const TYPE_NAMES: Record<BusinessType, string> = {
  medical_office: "a medical office",
  dental_office: "a dental office",
  professional_office: "a professional office",
  business_center: "a business center",
};

export function businessTypeFor(served: Served, words: string): BusinessType | "" {
  if (served === "medical") return /dent|orthodon|endodon|periodon|oral surg/i.test(words) ? "dental_office" : "medical_office";
  return served === "office" ? "professional_office" : "";
}

export function suggestionFor(
  permit: { number: string; address: string; city: string; projectType: ProjectType; issueDate: string; description: string },
  finding: { grade: Grade | null; served: Served; businessName: string; matches: Match[] },
): Suggestion | null {
  const match = finding.matches.find((m) => m.name === finding.businessName);
  if (!match || !finding.businessName || finding.served === "not_served") return null;
  const businessType = businessTypeFor(finding.served, `${match.name} ${match.sources.map((s) => s.category).join(" ")}`);
  const occupancy = assessOccupancy(finding.grade, match);
  const listed = [...new Set(match.sources.map((s) => PROVIDERS[s.provider]))].join(", ");
  const reason = [
    `A county permit issued ${formatDay(permit.issueDate)} covers ${WORK[permit.projectType]} at ${permit.address}, ${permit.city}.`,
    `${match.name} is listed there${businessType ? ` as ${TYPE_NAMES[businessType]}` : ""}.`,
    match.newAccount ? "The county lists a newly opened business account for it." : "",
    "A space that has just had work done may need cleaning. This is a reason to ask, not a known need.",
  ].filter(Boolean).join(" ");
  const description = permit.description.replace(/\s+/g, " ").trim();
  const phoneFrom = match.sources.find((s) => s.facts.includes("phone"));
  const emailFrom = match.sources.find((s) => s.facts.includes("email"));
  return {
    businessName: match.name,
    businessType,
    askForTitle: businessType === "medical_office" || businessType === "dental_office" ? "Practice manager" : "Office manager",
    reason,
    evidenceDetail:
      `Permit ${permit.number}: “${description.length > 300 ? `${description.slice(0, 300)}…` : description}”. ` +
      `Listed at the address by ${listed}, read ${match.sources[0]?.retrievedOn ?? ""}.`,
    phone: match.phones[0] ?? "",
    phoneSource: phoneFrom?.url ?? "",
    email: match.emails[0] ?? "",
    emailSource: emailFrom?.url ?? "",
    occupancy: occupancy.status,
    occupancyReasons: occupancy.reasons,
    cautions: [
      occupancy.status === "strong" || occupancy.status === "likely" ? "" : "It is not established that the business is there now.",
      businessType ? "" : "The sources do not say what kind of business it is.",
      match.phones.length > 1 ? "Sources give different phone numbers." : "",
      match.phones.length || match.emails.length ? "" : "No published contact was found.",
      PROJECT_TYPES[permit.projectType] ? "" : "The kind of work is unknown.",
    ].filter(Boolean),
  };
}
