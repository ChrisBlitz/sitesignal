import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CompanyForm } from "@/components/company/company-form";
import { companyFormData } from "@/components/company/form-data";
import { Logo } from "@/components/layout/logo";
import { PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { requireCompanyUser } from "@/lib/permissions";
import { signOut } from "../(auth)/actions";

export const metadata: Metadata = { title: "Tell us about your company" };

export default async function OnboardingPage() {
  const viewer = await requireCompanyUser();
  if (viewer.company.onboarded) redirect("/dashboard");
  const data = await companyFormData(viewer.company.id);
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8">
      <div className="mb-8 flex items-center justify-between gap-4">
        <Logo />
        <form action={signOut}>
          <Button type="submit" variant="outline">
            Log out
          </Button>
        </form>
      </div>
      <PageHeader title="Tell us about your company">
        We use this to match leads to you. You can change it later in Company settings.
      </PageHeader>
      <CompanyForm mode="onboarding" {...data} />
    </main>
  );
}
