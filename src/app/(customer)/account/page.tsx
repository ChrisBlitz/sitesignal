import type { Metadata } from "next";
import { PageHeader } from "@/components/page";
import { requireCustomer } from "@/lib/permissions";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "Account settings" };

export default async function AccountPage() {
  const viewer = await requireCustomer();
  return (
    <>
      <PageHeader title="Account settings">Your own sign-in details.</PageHeader>
      <ProfileForm name={viewer.name} email={viewer.email} />
    </>
  );
}
