import type { listLeadEvents } from "@/lib/leads/queries";
import { formatInstant } from "@/lib/dates";

const KINDS: Record<string, string> = {
  qualified: "Qualified",
  reopened: "Returned to research",
  early_watch: "Early Watch",
  not_relevant: "Marked not relevant",
  marked_incorrect: "Marked incorrect",
  returned_by_correction: "Returned to research by a permit correction",
  permit_added: "Permit added",
};

export function ResearchHistory({
  events,
}: {
  events: Awaited<ReturnType<typeof listLeadEvents>>;
}) {
  if (!events.length) return null;
  return (
    <section aria-labelledby="research-history">
      <h2 id="research-history" className="mb-2 text-section font-semibold">
        Research history
      </h2>
      <ol className="rounded-lg border">
        {events.map((event) => (
          <li key={event.id} className="border-t px-4 py-3 first:border-t-0">
            <p className="font-medium">{KINDS[event.kind] ?? event.kind}</p>
            {event.reason ? <p className="wrap-anywhere">{event.reason}</p> : null}
            <p className="text-xs wrap-anywhere text-muted-foreground">
              {event.actor_email || "Unknown account"}, {formatInstant(new Date(event.at))}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
