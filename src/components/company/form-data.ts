import "server-only";
import { notFound } from "next/navigation";
import { getCompany } from "@/lib/companies/queries";
import { EMPLOYEE_RANGES, type EmployeeRange, type Specialty } from "@/lib/domain";
import { listCounties } from "@/lib/permits/queries";

/** What the company form starts from. */
export async function companyFormData(companyId: string) {
  const [company, counties] = await Promise.all([getCompany(companyId), listCounties()]);
  if (!company) notFound();
  return {
    version: company.updated_at,
    counties,
    saved: {
      name: company.name,
      website: company.website ?? "",
      phone: company.phone ?? "",
      // Text stored before there were ranges can't be chosen, so it starts empty.
      employeeRange: Object.hasOwn(EMPLOYEE_RANGES, company.employee_range ?? "")
        ? (company.employee_range as EmployeeRange)
        : ("" as const),
      counties: company.areas.map((a) => a.county!.id).toSorted(),
      // A county that has since opened is chosen as a service area instead.
      waitlist: company.waitlist
        .filter((w) => !w.county!.is_live)
        .map((w) => w.county!.id)
        .toSorted(),
      specialties: company.specialties.map((s) => s.specialty as Specialty).toSorted(),
    },
  };
}
