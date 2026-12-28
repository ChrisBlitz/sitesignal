import type { getCompany } from "@/lib/companies/queries";
import { SPECIALTIES, type Specialty } from "@/lib/domain";

type Company = NonNullable<Awaited<ReturnType<typeof getCompany>>>;

/** Counties served, then any waited for. */
export function areaText(company: Pick<Company, "areas" | "waitlist">): string {
  const served = company.areas.map((a) => `${a.county!.name} County`).toSorted();
  const waiting = company.waitlist.map((w) => `${w.county!.name} County (waitlist)`).toSorted();
  return [...served, ...waiting].join(", ") || "None chosen";
}

export function specialtyText(company: Pick<Company, "specialties">): string {
  return (
    company.specialties
      .map((s) => SPECIALTIES[s.specialty as Specialty])
      .toSorted()
      .join(", ") || "None chosen"
  );
}
