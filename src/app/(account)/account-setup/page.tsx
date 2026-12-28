import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { requireViewer } from "@/lib/permissions";
import { homePathFor } from "@/lib/permissions/routes";
import { signOut } from "../../(auth)/actions";
import { AccountSetupForm } from "../../(auth)/forms";

export const metadata: Metadata = { title: "Finish setting up" };

export default async function AccountSetupPage() {
  const viewer = await requireViewer();
  if (viewer.role !== "incomplete") redirect(homePathFor(viewer.role));
  return (
    <>
      <h1 className="mb-2 text-title font-semibold">Finish setting up your account</h1>
      <p className="mb-4 text-muted-foreground">{viewer.email} is confirmed.</p>
      <AccountSetupForm />
      <form action={signOut} className="mt-4 grid">
        <Button type="submit" variant="outline">
          Log out
        </Button>
      </form>
    </>
  );
}
