import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page";
import { requireAdmin } from "@/lib/permissions";
import { loadTasks } from "@/lib/operations/load";
import { URGENCY } from "@/lib/operations/tasks";
import { countDecided, countQueue } from "@/lib/leads/queries";
import { countPermits } from "@/lib/permits/queries";

export const metadata: Metadata = { title: "Admin overview" };

export default async function AdminOverviewPage() {
  await requireAdmin();
  const [{ delivery: problems, tasks }, permits, queue, decided] = await Promise.all([
    loadTasks(),
    countPermits(),
    countQueue(),
    countDecided(),
  ]);
  const counts = [
    { label: "Permits", value: permits },
    { label: "Waiting for research", value: queue },
    { label: "Qualified leads", value: decided.qualified },
    { label: "Early Watch", value: decided.earlyWatch },
  ];
  return (
    <>
      <PageHeader title="Overview" />
      <div className="grid items-start gap-6 lg:grid-cols-2">
      <dl className="grid grid-cols-2 gap-4">
        {counts.map((stat) => (
          <div key={stat.label} className="rounded-lg border p-4">
            <dt className="text-xs text-muted-foreground">{stat.label}</dt>
            <dd className="mt-2 font-mono text-2xl">{stat.value ?? "–"}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-6">
      {problems.length ? (
        <section
          aria-labelledby="attention"
          className="grid gap-2 rounded-lg border border-warning/40 p-4"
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
      ) : null}
      <section aria-labelledby="needs-you">
        <h2 id="needs-you" className="text-section font-semibold">
          {tasks.length || problems.length ? `Waiting for you: ${tasks.length + (problems.length ? 1 : 0)}` : "Nothing needs you"}
        </h2>
        {tasks.length ? (
          <ol aria-label="Tasks" className="mt-2 grid gap-2">
            {tasks.map((task) => (
              <li key={task.id} className="rounded-lg border p-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 className="font-medium wrap-anywhere">{task.title}</h3>
                  <span className={task.urgency === "now" ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>
                    {URGENCY[task.urgency]}
                  </span>
                  {task.blocks ? <span className="text-xs text-muted-foreground">Holds up: {task.blocks}</span> : null}
                </div>
                <p className="mt-1 text-muted-foreground wrap-anywhere">{task.why}</p>
                <Link href={task.href} className="inline-flex items-center text-primary underline underline-offset-2 phone:min-h-11">
                  {task.action}
                </Link>
              </li>
            ))}
          </ol>
        ) : null}
      </section>
      </div>
      </div>
    </>
  );
}
