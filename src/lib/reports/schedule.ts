/*
 * When the scheduled job runs. Twice a day, so an email that couldn't be
 * confirmed is tried again inside the provider's day of duplicate protection.
 * vercel.json says the same; a test holds them together.
 */
export const RUN_HOURS_UTC = [13, 21] as const;

export function nextRunAt(now: Date): Date {
  for (const days of [0, 1]) {
    for (const hour of RUN_HOURS_UTC) {
      const at = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days, hour),
      );
      if (at > now) return at;
    }
  }
  throw new Error("No scheduled hour");
}
