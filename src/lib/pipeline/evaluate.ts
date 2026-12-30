/**
 * How far each opportunity gets against the nine qualification requirements
 * without a person. It decides nothing: only an admin approving a lead qualifies
 * it, and the database refuses anything else.
 */
import type { Served } from "@/lib/enrichment/category";
import type { Grade } from "@/lib/enrichment/grade";

export const REQUIREMENTS = {
  business: "Business name",
  address: "Property address",
  projectType: "Project type",
  businessType: "Business type",
  issueDate: "Permit issue date",
  contact: "Working phone or email",
  askFor: "Contact role",
  opportunity: "Cleaning opportunity rationale",
  permitNumber: "Source permit number",
} as const;
export type Requirement = keyof typeof REQUIREMENTS;

export const STANDINGS = {
  permit: "Met by the permit",
  person: "Confirmed by a person",
  listing: "Published, not confirmed",
  drafted: "Can be drafted",
  missing: "Missing",
} as const;
export type Standing = keyof typeof STANDINGS;

export const DECISIONS = {
  qualified: "Qualified",
  call: "Ready for a phone call",
  exception: "Needs a decision",
  waiting: "Waiting for information",
  rejected: "Rejected automatically",
} as const;
export type Decision = keyof typeof DECISIONS;

export interface EvaluateInput {
  permitNumber: string;
  address: string;
  projectType: string;
  issueDate: string;
  /** The classifier excluded the permit, and why. */
  excluded: string | null;
  /** An admin set it aside. */
  notRelevant: boolean;
  qualified: boolean;
  /** An admin confirmed the business at this address. */
  confirmed: boolean;
  finding: {
    grade: Grade | null;
    served: Served;
    businessName: string;
    phone: string;
    email: string;
    failed: boolean;
  } | null;
}

export interface Evaluation {
  decision: Decision;
  why: string;
  requirements: Record<Requirement, Standing>;
  /**
   * Would pass the proposed published-evidence policy. That policy is not in
   * force: this only counts what it would change.
   */
  publishedOnly: boolean;
}

export function evaluate(input: EvaluateInput): Evaluation {
  const found = input.finding;
  const servedByListing = found?.served === "medical" || found?.served === "office";
  const published = Boolean(found?.phone || found?.email);
  const fromPermit = (value: string): Standing => (value.trim() ? "permit" : "missing");
  const requirements: Record<Requirement, Standing> = input.qualified
    ? (Object.fromEntries(Object.keys(REQUIREMENTS).map((key) => [key, "person"])) as Record<Requirement, Standing>)
    : {
        business: input.confirmed ? "person" : found?.businessName ? "listing" : "missing",
        address: fromPermit(input.address),
        projectType: fromPermit(input.projectType),
        businessType: servedByListing ? "listing" : "missing",
        issueDate: fromPermit(input.issueDate),
        // Only a call or a reply can meet this, and both are recorded on a lead.
        contact: published ? "listing" : "missing",
        askFor: "drafted",
        opportunity: "drafted",
        permitNumber: fromPermit(input.permitNumber),
      };
  const publishedOnly =
    !input.qualified && !input.excluded && !input.notRelevant && !!found && !found.failed &&
    found.grade === "A" && servedByListing && published;

  const answer = (decision: Decision, why: string): Evaluation => ({ decision, why, requirements, publishedOnly });
  if (input.qualified) return answer("qualified", "An admin approved the lead.");
  if (input.notRelevant) return answer("rejected", "An admin set the permit aside.");
  if (input.excluded) return answer("rejected", input.excluded);
  if (!found) return answer("waiting", "Not researched yet.");
  if (found.failed) return answer("exception", "Research failed. It is tried again on the next run.");
  if (found.grade === "C") return answer("exception", "The sources disagree or several businesses fit.");
  if (found.served === "not_served") return answer("rejected", "The business there is of a kind SiteSignal does not serve.");
  const worthCalling = found.grade === "A" || (found.grade === "B" && servedByListing);
  if (worthCalling && published) {
    return answer("call", "A published contact exists. A call or a reply must confirm it.");
  }
  if (worthCalling) return answer("waiting", "A business was found, with no published contact.");
  return answer("waiting", "No source settles which business is there. Tried again when listings change.");
}
