import type { Metadata } from "next";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { requireAdmin } from "@/lib/permissions";

export const metadata: Metadata = { title: "Admin overview" };

export default async function AdminOverviewPage() {
  await requireAdmin();
  return (
    <>
      <PageHeader title="Overview" />
      <EmptyState title="Nothing to review yet">
        Permits and reports appear here once they are added.
      </EmptyState>
    </>
  );
}
