/**
 * A PROPOSED rule for approving a lead without a person looking. It is not in
 * force: nothing calls qualify on the strength of it, and only an admin's
 * approval qualifies a lead. It exists so the owner can see what it would cover
 * before deciding. It adds conditions to the nine and removes none.
 */
import type { Occupancy } from "@/lib/research/occupancy";
import { openConcerns, type ReviewLead } from "./standing";

export function approvalBlockers(lead: ReviewLead, occupancy: Occupancy | null): string[] {
  const contact = lead.facts.contacts.some((c) => c.state === "verified" && c.at && c.by);
  return [
    lead.qualifiedAt ? "It is already qualified." : "",
    lead.missing.length ? "Not all nine requirements are met." : "",
    contact ? "" : "No contact was verified by a call or a reply.",
    lead.duplicate ? "It duplicates another lead." : "",
    openConcerns(lead).length ? "A concern is waiting." : "",
    lead.countyLive ? "" : "Its county is not live.",
    occupancy === "strong" || occupancy === "likely" ? "" : "Research does not support that the business is there now.",
  ].filter(Boolean);
}
