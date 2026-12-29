import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/permissions";
import { CountyForm } from "./county-form";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import permits" };

const TABS = [
  { county: false, href: "/admin/permits/import", label: "CSV file" },
  { county: true, href: "/admin/permits/import?type=county", label: "County report" },
];

export default async function ImportPermitsPage({ searchParams }: PageProps<"/admin/permits/import">) {
  await requireAdmin();
  const county = (await searchParams).type === "county";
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
      <nav aria-label="Kind of file" className="mb-4 flex gap-2">
        {TABS.map((tab) => (
          <Button key={tab.label} asChild variant={tab.county === county ? "default" : "outline"}>
            <Link href={tab.href} aria-current={tab.county === county ? "page" : undefined}>
              {tab.label}
            </Link>
          </Button>
        ))}
      </nav>
      {county ? <CountyForm /> : <ImportForm />}
    </>
  );
}
