/** Shared vocabulary from handoff section 5. Values are what the database stores. */
export const PROJECT_TYPES = {
  tenant_improvement: "Tenant improvement",
  new_construction: "New construction",
  interior_alteration: "Interior alteration",
  change_of_use: "Change of use",
  occupancy_only: "Occupancy only",
} as const;

export const BUSINESS_TYPES = {
  medical_office: "Medical office",
  dental_office: "Dental office",
  professional_office: "Professional office",
  business_center: "Business center",
} as const;

export const SPECIALTIES = {
  office: "General office cleaning",
  medical: "Medical office cleaning",
} as const;

export const EMPLOYEE_RANGES = {
  "1-5": "1–5",
  "6-15": "6–15",
  "16-30": "16–30",
  "31+": "31 or more",
} as const;

export type EmployeeRange = keyof typeof EMPLOYEE_RANGES;
export type ProjectType = keyof typeof PROJECT_TYPES;
export type BusinessType = keyof typeof BUSINESS_TYPES;
export type Specialty = keyof typeof SPECIALTIES;

/** Medical and dental need medical cleaning; everything else needs general office. */
export function specialtyFor(businessType: BusinessType): Specialty {
  return businessType === "medical_office" || businessType === "dental_office"
    ? "medical"
    : "office";
}
