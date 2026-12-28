import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page";
import { requireAdmin } from "@/lib/permissions";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import permits" };

export default async function ImportPermitsPage() {
  await requireAdmin();
  return (
    <>
      <Link
        href="/admin/permits"
        className="mb-3 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground phone:min-h-11"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Permits
      </Link>
      <PageHeader title="Import permits">
        Check the preview before anything is saved.
      </PageHeader>
      <p className="mb-4">
        <Link
          href="/admin/permits/imports"
          className="inline-flex items-center text-primary underline underline-offset-2 phone:min-h-11"
        >
          Past imports
        </Link>
      </p>
      <ImportForm />
    </>
  );
}
