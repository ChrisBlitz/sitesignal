import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page";
import { requireAdmin } from "@/lib/permissions";
import { CountyForm } from "./county-form";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import permits" };

const TABS = [
  { county: true, href: "/admin/permits/import", label: "County report", note: "The county's Excel file (.xlsx)" },
  { county: false, href: "/admin/permits/import?type=csv", label: "CSV file", note: "A spreadsheet you filled in (.csv)" },
];

export default async function ImportPermitsPage({ searchParams }: PageProps<"/admin/permits/import">) {
  await requireAdmin();
  const county = (await searchParams).type !== "csv";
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
      <h2 className="mb-2 text-section font-semibold">What are you importing?</h2>
      <nav aria-label="Kind of file" className="mb-6 grid max-w-2xl grid-cols-2 gap-3 phone:grid-cols-1">
        {TABS.map((tab) => (
          <Link
            key={tab.label}
            href={tab.href}
            aria-current={tab.county === county ? "page" : undefined}
            className="grid rounded-lg border-2 px-4 py-3 hover:bg-surface aria-[current=page]:border-primary aria-[current=page]:bg-surface"
          >
            <span className="font-semibold">{tab.label}</span>
            <span className="text-xs text-muted-on-tint">{tab.note}</span>
          </Link>
        ))}
      </nav>
      {county ? <CountyForm /> : <ImportForm />}
    </>
  );
}
