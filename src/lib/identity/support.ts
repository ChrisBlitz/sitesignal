/** How well outside sources place a business at a permit's address. Mirrors the database's rule. */

export const EVIDENCE_KINDS = {
  permit_record: "Permit record",
  business_website: "Business website",
  public_registry: "Public registry",
  other_public_source: "Other public source",
  phone_call: "Phone call",
  email_reply: "Email reply",
} as const;
export type EvidenceKind = keyof typeof EVIDENCE_KINDS;
export const NEEDS_LINK: EvidenceKind[] = ["business_website", "public_registry", "other_public_source"];

export const ROLES = {
  occupant: "Occupant",
  owner: "Property owner",
  applicant_contractor: "Applicant or contractor",
  unknown: "Role unknown",
} as const;
export type Role = keyof typeof ROLES;

export const SUPPORT = {
  none: "Not supported",
  weak: "Weak support",
  supported: "Supported",
} as const;
export type Support = keyof typeof SUPPORT;

export interface Evidence {
  kind: string;
  names_address: boolean;
  names_unit: boolean;
  checked_address: string;
}

export const addressKey = (address: string, city: string) =>
  `${address}, ${city}`.trim().replace(/\s+/g, " ").toLowerCase();

export function supportLevel(evidence: Evidence[], address: string, hasUnit: boolean): Support {
  const outside = evidence.filter((e) => e.kind !== "permit_record");
  const here = outside.filter((e) => e.names_address && e.checked_address === address);
  if (here.some((e) => e.names_unit || !hasUnit) || new Set(here.map((e) => e.kind)).size >= 2) {
    return "supported";
  }
  return outside.length ? "weak" : "none";
}
