import Link from "next/link";
import { formatDay, type Day } from "@/lib/dates";

interface Report {
  id: string;
  name: string;
  delivered: string;
  leads: number;
}

export function RecentReports({ reports, next }: { reports: Report[]; next: Day | "preparing" | null }) {
  return (
    <section aria-labelledby="recent-reports" className="grid gap-2 rounded-lg border p-4">
      <h2 id="recent-reports" className="text-section font-semibold">
        Recent reports
      </h2>
      {reports.length ? (
        <ul>
          {reports.map((report) => (
            <li key={report.id} className="border-t">
              <Link href={`/reports/${report.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-primary">
                <span className="min-w-0">
                  <span className="block font-medium">{report.name}</span>
                  <span className="block text-xs text-muted-foreground">{report.delivered}</span>
                </span>
                <span className="text-xs whitespace-nowrap">
                  {report.leads} {report.leads === 1 ? "lead" : "leads"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">No reports yet.</p>
      )}
      {next ? (
        <p className="text-xs text-muted-foreground">
          {next === "preparing" ? "Your next report is being prepared." : `Next report is due ${formatDay(next)}.`}
        </p>
      ) : null}
      <Link href="/reports" className="inline-flex items-center text-xs font-semibold text-primary hover:underline phone:min-h-11">
        Report history →
      </Link>
    </section>
  );
}
