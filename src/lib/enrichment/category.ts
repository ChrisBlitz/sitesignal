/** Which served business type a source's category suggests. A suggestion, never the lead's business type. */
export const SERVED = {
  medical: "Medical or dental",
  office: "Office",
  unknown: "Type unknown",
  not_served: "Not served",
} as const;
export type Served = keyof typeof SERVED;

const NOT_MEDICAL = /hospital|home_health|pharmacy|medical_supply|emergency_room|nursing|ambulance/;
const OFFICE_GROUPS = [
  "legal_service", "financial_service", "professional_service", "corporate_or_business_office",
  "technical_service", "real_estate_service",
];
const NOT_OFFICE = /atm$|bank_or_credit_union|money_transfer|installment_loans|cleaning_service|computer_repair/;

/** Overture's taxonomy path, outermost first, joined with "/". */
export function servedByOverture(path: string): Served {
  if (!path) return "unknown";
  const [top, group = ""] = path.split("/");
  if (top === "health_care") return NOT_MEDICAL.test(path) ? "not_served" : "medical";
  if (top !== "services_and_business") return "not_served";
  if (NOT_OFFICE.test(path)) return "not_served";
  return OFFICE_GROUPS.includes(group) || path.includes("architect") ? "office" : "not_served";
}

/** NPPES provider taxonomy codes, for organisations. */
export function servedByNppes(code: string): Served {
  if (!code) return "unknown";
  // Agencies (25), suppliers, pharmacies and transport (33, 34), hospitals and facilities (27, 28, 31, 32).
  if (/^(25|27|28|31|32|33|34|38)/.test(code)) return "not_served";
  return "medical";
}

/** One answer for a business listed by several sources: a served type wins over unknown, and unknown over not served. */
export function servedOf(all: Served[]): Served {
  return (["medical", "office"] as const).find((type) => all.includes(type))
    ?? (all.includes("not_served") ? "not_served" : "unknown");
}
