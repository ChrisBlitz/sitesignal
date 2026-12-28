import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { requireViewer } from "@/lib/permissions";
import { homePathFor } from "@/lib/permissions/routes";

export const metadata: Metadata = { title: "No access" };

export default async function NoAccessPage() {
  const viewer = await requireViewer();
  return (
    <>
      <h1 className="mb-2 text-title font-semibold">You don&apos;t have access to that page</h1>
      <p className="mb-4 text-muted-foreground">It&apos;s only for our internal team.</p>
      <Button asChild>
        <Link href={homePathFor(viewer.role)}>Go to your home page</Link>
      </Button>
    </>
  );
}
