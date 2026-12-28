import { DataTable } from "@/components/data-table";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader, SampleDataBanner, StatStrip } from "@/components/page";
import { GuaranteeMeter } from "@/components/slot-meter";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/ui/statuses";

const LEADS: [string, string, string, string, string, LeadStatus][] = [
  ["Ashburn Medical Associates", "Medical office", "Ashburn", "Tenant improvement", "Dec 14", "interested"],
  ["Sterling Business Center", "Business center", "Sterling", "Interior alteration", "Dec 11", "not_contacted"],
  ["Leesburg Professional Offices", "Professional office", "Leesburg", "New construction", "Dec 10", "contacted"],
  ["Blue Ash Dental Studio", "Dental office", "Ashburn", "Tenant improvement", "Dec 9", "not_contacted"],
  ["Kestrel Accounting Group", "Professional office", "Sterling", "Tenant improvement", "Dec 4", "quote_requested"],
];

export default function CustomerShellReference() {
  return (
    <AppShell
      variant="customer"
      currentPath="/dashboard"
      user={{ initials: "DW", name: "Dana Whitlock", detail: "Potomac Ridge Cleaning" }}
      banner={<SampleDataBanner />}
    >
      <PageHeader title="Hello, Dana" action={<Button>Contact 3 new leads</Button>}>
        <span className="text-foreground">Potomac Ridge Cleaning</span>
        <span>Billing period Dec 1 – 31, 2026</span>
        <StatusMark status={{ label: "Subscription active", shape: "solid", tone: "success" }} />
      </PageHeader>

      <StatStrip
        stats={[
          { label: "Qualified leads this month", value: 8, note: "Dec 1 – 26" },
          { label: "Leads contacted", value: 16, note: "of 19 since October" },
          { label: "Interested businesses", value: 4, note: "incl. quotes requested" },
          { label: "Contracts won", value: 2, note: "since October" },
        ]}
      />

      <section className="mt-6 flex flex-wrap items-center gap-x-12 gap-y-3 rounded-lg border p-4">
        <div className="min-w-0">
          <h2 className="mb-2 text-section font-semibold">8 of 6 guaranteed leads delivered</h2>
          <GuaranteeMeter delivered={8} />
          <p className="mt-2 text-xs text-muted-foreground">
            Guaranteed: 6. Target: 10, not guaranteed.
          </p>
        </div>
        <div className="min-w-64 flex-1">
          <h3 className="text-section font-semibold">Monthly guarantee: met for December</h3>
          <p className="text-muted-foreground">
            Both December reports count together: 4 leads on Dec 11 and 4 on Dec 22. No refund is due.
          </p>
        </div>
      </section>

      <h2 className="mt-6 mb-2 text-section font-semibold">Recent leads</h2>
      <DataTable
        label="Recent leads"
        rows={LEADS}
        rowKey={(lead) => lead[0]}
        columns={[
          { key: "business", header: "Business", cell: (lead) => lead[0] },
          { key: "type", header: "Type", cell: (lead) => lead[1] },
          { key: "location", header: "Location", cell: (lead) => lead[2] },
          { key: "project", header: "Project", cell: (lead) => lead[3] },
          { key: "date", header: "Permit date", cell: (lead) => lead[4] },
          { key: "status", header: "Status", cell: (lead) => <StatusMark status={LEAD_STATUSES[lead[5]]} /> },
        ]}
      />
    </AppShell>
  );
}
