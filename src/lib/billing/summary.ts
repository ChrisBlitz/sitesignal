import { addDays, dayOf } from "@/lib/dates";

/** A billed period as the New York days the screens show. */
export function periodDays(startsAt: string, endsAt: string) {
  const startsOn = dayOf(new Date(startsAt));
  const nextStartsOn = dayOf(new Date(endsAt));
  return { startsOn, nextStartsOn, lastDay: addDays(nextStartsOn, -1) };
}

export const dollars = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
