import { DataTable } from "@/components/data-table";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader, SampleDataBanner, StatStrip } from "@/components/page";
import { SlotMeter } from "@/components/slot-meter";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";

const REPORTS: [string, number][] = [
  ["Potomac Ridge Cleaning", 4],
  ["Goose Hollow Janitorial", 1],
  ["Blue Heron Building Care", 2],
  ["Catoctin Office Services", 2],
];

const ATTENTION: [string, string][] = [
  ["4 permits to research", "3 not started"],
  ["4 leads with open spots", "Each can go to three companies"],
  ["Runway is on the waitlist", "It serves Fairfax County, which isn’t live yet"],
  ["Millrace payment is past due", "Subscription paused"],
];

export default function AdminShellReference() {
  return (
    <AppShell
      variant="admin"
      currentPath="/admin"
      user={{ initials: "RO", name: "Research desk", detail: "Internal access" }}
      counts={{
        "/admin/permits": 12,
        "/admin/research": 4,
        "/admin/leads": 5,
        "/admin/early-watch": 2,
        "/admin/reports": 4,
      }}
      banner={<SampleDataBanner />}
    >
      <PageHeader title="Overview" action={<Button>Start research</Button>}>
        <span>January report 1</span>
        <span>Dec 23, 2026 – Jan 8, 2027</span>
      </PageHeader>

      <StatStrip
        stats={[
          { label: "Permits imported", value: 12 },
          { label: "Leads researched", value: 9 },
          { label: "Qualified leads", value: 5 },
          { label: "Early Watch leads", value: 2 },
          { label: "Active customers", value: 4 },
          { label: "Reports awaiting delivery", value: 4 },
        ]}
      />

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)_19rem] items-start gap-8 compact:grid-cols-1">
        <section>
          <h2 className="mb-2 text-section font-semibold">Reports awaiting delivery</h2>
          <DataTable
            label="Reports awaiting delivery"
            rows={REPORTS}
            rowKey={(report) => report[0]}
            columns={[
              { key: "customer", header: "Customer", cell: (r) => r[0] },
              { key: "leads", header: "Leads assigned", cell: (r) => r[1] },
              {
                key: "guarantee",
                header: "January guarantee",
                cell: (r) => <SlotMeter filled={r[1]} total={6} label={`${r[1]} of 6 leads`} />,
              },
              {
                key: "status",
                header: "Status",
                cell: () => <StatusMark status={{ label: "Ready to review", shape: "half", tone: "navy" }} />,
              },
            ]}
          />
        </section>
        <section>
          <h2 className="mb-2 text-section font-semibold">Needs attention</h2>
          <ul className="border-t">
            {ATTENTION.map(([title, detail]) => (
              <li key={title} className="border-b py-3">
                <p className="font-medium">{title}</p>
                <p className="text-muted-foreground">{detail}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </AppShell>
  );
}
