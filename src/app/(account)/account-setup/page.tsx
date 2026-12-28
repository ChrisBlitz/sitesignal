import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { requireViewer } from "@/lib/permissions";
import { homePathFor } from "@/lib/permissions/routes";
import { signOut } from "../../(auth)/actions";

export const metadata: Metadata = { title: "Account not set up" };

export default async function AccountSetupPage() {
  const viewer = await requireViewer();
  if (viewer.role !== "incomplete") redirect(homePathFor(viewer.role));
  return (
    <>
      <h1 className="mb-2 text-title font-semibold">Your account isn&apos;t set up yet</h1>
      <p className="mb-4 text-muted-foreground">
        {viewer.email} isn&apos;t linked to a company. Contact us and we&apos;ll finish the setup.
      </p>
      <form action={signOut} className="grid">
        <Button type="submit" variant="outline">
          Log out
        </Button>
      </form>
    </>
  );
}
