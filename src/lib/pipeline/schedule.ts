/** When the pipeline runs. Keep in step with .github/workflows/pipeline.yml. */
export const STAGES = {
  collect: "Permit collection",
  research: "Business research",
  evaluate: "Qualification check",
  match: "Customer matching",
  billing: "Subscription check",
  reports: "Report delivery",
} as const;
export type Stage = keyof typeof STAGES;

export const DAILY_AT_UTC = { hour: 10, minute: 30 };

export function nextPipelineRun(now: Date): Date {
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), DAILY_AT_UTC.hour, DAILY_AT_UTC.minute),
  );
  if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** A day and a half without a scheduled run means the schedule has stopped, or never started. */
export const LATE_AFTER_MS = 36 * 3_600_000;
