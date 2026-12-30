import { LATE_AFTER_MS } from "@/lib/pipeline/schedule";

const STUCK_AFTER_MS = 2 * 3_600_000;

export interface Watched {
  /** Newest first. */
  runs: { trigger: string; started_at: string; finished_at: string | null; steps: { stage: string; outcome: string }[] }[];
  unconfirmedSends: number;
}

export function problemsFrom({ runs, unconfirmedSends }: Watched, now: Date): string[] {
  const age = (at: string) => now.getTime() - Date.parse(at);
  const problems: string[] = [];
  const scheduled = runs.find((run) => run.trigger === "schedule");
  if (!scheduled) problems.push("No scheduled run is on record.");
  else if (age(scheduled.started_at) > LATE_AFTER_MS) problems.push("No scheduled run in over a day and a half.");
  if (runs.some((run) => !run.finished_at && age(run.started_at) > STUCK_AFTER_MS && run === runs[0])) {
    problems.push("The latest run started over two hours ago and has not finished.");
  }
  const latest = new Map<string, string>();
  for (const run of runs) {
    for (const step of run.steps) if (!latest.has(step.stage)) latest.set(step.stage, step.outcome);
  }
  for (const [stage, outcome] of latest) if (outcome === "failed") problems.push(`The ${stage} stage failed last time.`);
  if (unconfirmedSends) problems.push(`${unconfirmedSends} report send(s) are unconfirmed.`);
  return problems;
}
