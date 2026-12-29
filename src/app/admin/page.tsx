import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { requireAdmin } from "@/lib/permissions";
import { getDeliveryAttention } from "@/lib/reports/queries";

export const metadata: Metadata = { title: "Admin overview" };

export default async function AdminOverviewPage() {
  await requireAdmin();
  const problems = await getDeliveryAttention();
  return (
    <>
      <PageHeader title="Overview" />
      {problems.length ? (
        <section
          aria-labelledby="attention"
          className="grid max-w-3xl gap-2 rounded-lg border border-warning/40 p-4"
        >
          <h2 id="attention" className="text-section font-semibold">
            Report delivery needs you
          </h2>
          <ul className="grid gap-1">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
          <Link
            href="/admin/reports"
            className="justify-self-start text-primary underline-offset-2 hover:underline phone:inline-flex phone:min-h-11 phone:items-center"
          >
            Open Reports
          </Link>
        </section>
      ) : (
        <EmptyState title="Nothing needs you">
          Report delivery problems show here. Research work is in the Work queue.
        </EmptyState>
      )}
    </>
  );
}
