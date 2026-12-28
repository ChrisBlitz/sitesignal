/**
 * Times are stored in UTC. Business days and billing boundaries are New York
 * calendar days. A `Day` is such a date, written YYYY-MM-DD.
 */
export type Day = string;

export const BUSINESS_TIME_ZONE = "America/New_York";

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

const wallClock = new Intl.DateTimeFormat("en-US", {
  timeZone: BUSINESS_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function parts(day: Day): [number, number, number] {
  const match = DAY_PATTERN.exec(day);
  if (match) {
    const [year, month, date] = match.slice(1).map(Number);
    const check = new Date(Date.UTC(year, month - 1, date));
    // Date.UTC reads years 0 to 99 as 1900 to 1999, so the year is compared too.
    if (check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === date) {
      return [year, month, date];
    }
  }
  throw new RangeError(`Not a calendar date: ${day}`);
}

export function isDay(value: string): boolean {
  try {
    parts(value);
    return true;
  } catch {
    return false;
  }
}

const toDay = (utcMs: number): Day => new Date(utcMs).toISOString().slice(0, 10);

function newYorkParts(instant: Date) {
  const get: Record<string, number> = {};
  for (const part of wallClock.formatToParts(instant)) get[part.type] = Number(part.value);
  return get;
}

/** The New York calendar date of an instant. */
export function dayOf(instant: Date): Day {
  const p = newYorkParts(instant);
  return toDay(Date.UTC(p.year, p.month - 1, p.day));
}

/** The instant a New York day begins. Daylight saving never changes clocks at midnight. */
export function startOfDay(day: Day): Date {
  const [year, month, date] = parts(day);
  const target = Date.UTC(year, month - 1, date);
  const offsetAt = (ms: number) => {
    const p = newYorkParts(new Date(ms));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
  };
  const guess = target - offsetAt(target);
  return new Date(target - offsetAt(guess));
}

export function addDays(day: Day, count: number): Day {
  const [year, month, date] = parts(day);
  return toDay(Date.UTC(year, month - 1, date + count));
}

/** Same day of a later month, or that month's last day when it is shorter. */
export function addMonths(day: Day, count: number): Day {
  const [year, month, date] = parts(day);
  const lastDate = new Date(Date.UTC(year, month + count, 0)).getUTCDate();
  return toDay(Date.UTC(year, month - 1 + count, Math.min(date, lastDate)));
}

export function daysBetween(from: Day, to: Day): number {
  const utc = (day: Day) => {
    const [year, month, date] = parts(day);
    return Date.UTC(year, month - 1, date);
  };
  return Math.round((utc(to) - utc(from)) / MS_PER_DAY);
}

const dayFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** "Dec 24, 2026". */
export function formatDay(day: Day): string {
  const [year, month, date] = parts(day);
  return dayFormat.format(Date.UTC(year, month - 1, date));
}

const instantFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: BUSINESS_TIME_ZONE,
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** "Dec 28, 2026, 3:55 PM", in New York. */
export function formatInstant(instant: Date): string {
  return instantFormat.format(instant);
}
