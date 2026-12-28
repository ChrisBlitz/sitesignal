import type { Metadata } from "next";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { requireCustomer } from "@/lib/permissions";

export const metadata: Metadata = { title: "Overview" };

export default async function DashboardPage() {
  const viewer = await requireCustomer();
  const firstName = viewer.name.split(/\s+/)[0];
  return (
    <>
      <PageHeader title={firstName ? `Hello, ${firstName}` : "Hello"}>
        <span className="text-foreground">{viewer.company.name}</span>
      </PageHeader>
      <EmptyState title="Your first leads are on the way">
        Leads show up here with your first report.
      </EmptyState>
    </>
  );
}
