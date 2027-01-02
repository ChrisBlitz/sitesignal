import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CompanyForm } from "@/components/company/company-form";
import { companyFormData } from "@/components/company/form-data";
import { AuthShell } from "@/components/layout/auth-shell";
import { PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { requireCompanyUser } from "@/lib/permissions";
import { signOut } from "../(auth)/actions";

export const metadata: Metadata = { title: "Company setup" };

export default async function OnboardingPage() {
  const viewer = await requireCompanyUser();
  if (viewer.company.onboarded) redirect("/dashboard");
  const data = await companyFormData(viewer.company.id);
  return (
    <AuthShell wide>
      <div className="flex items-start justify-between gap-4">
        <PageHeader title="Company setup">Where you work and what you clean.</PageHeader>
        <form action={signOut}>
          <Button type="submit" variant="outline">
            Log out
          </Button>
        </form>
      </div>
      <CompanyForm mode="onboarding" {...data} />
    </AuthShell>
  );
}
