import type { Metadata } from "next";
import { CompanyForm } from "@/components/company/company-form";
import { companyFormData } from "@/components/company/form-data";
import { PageHeader } from "@/components/page";
import { requireCustomer } from "@/lib/permissions";

export const metadata: Metadata = { title: "Company settings" };

export default async function CompanySettingsPage() {
  const viewer = await requireCustomer();
  const data = await companyFormData(viewer.company.id);
  return (
    <>
      <PageHeader title="Company settings">
        Areas and specialties we match on.
      </PageHeader>
      <CompanyForm mode="settings" {...data} />
    </>
  );
}
