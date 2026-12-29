import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { getLeadSummary } from "@/lib/customer-leads/queries";
import { requireCustomer } from "@/lib/permissions";

export const metadata: Metadata = { title: "Overview" };

export default async function DashboardPage() {
  const viewer = await requireCustomer();
  const firstName = viewer.name.split(/\s+/)[0];
  const { total } = await getLeadSummary();
  return (
    <>
      <PageHeader title={firstName ? `Hello, ${firstName}` : "Hello"}>
        <span className="text-foreground">{viewer.company.name}</span>
      </PageHeader>
      {total ? (
        <Button asChild>
          <Link href="/leads">
            See your {total} {total === 1 ? "lead" : "leads"}
          </Link>
        </Button>
      ) : (
        <EmptyState title="Your first leads are on the way">
          Leads show up here with your first report.
        </EmptyState>
      )}
    </>
  );
}
