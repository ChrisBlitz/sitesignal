"use client";

import { useContext } from "react";
import { Button } from "@/components/ui/button";
import type { Suggestion } from "@/lib/research/suggest";
import { OCCUPANCY } from "@/lib/research/occupancy";
import { LeadForm } from "./use-name";

/** What research found, and one button that types it into the form. */
export function SuggestionPanel({ suggestion }: { suggestion: Suggestion }) {
  const form = useContext(LeadForm);
  if (!form) return null;
  return (
    <section aria-labelledby="suggestion" className="rounded-lg border bg-surface p-4">
      <h2 id="suggestion" className="text-section font-semibold">
        From research: {suggestion.businessName}
      </h2>
      <p className="mt-1">
        Occupancy: <strong>{OCCUPANCY[suggestion.occupancy]}</strong>. {suggestion.occupancyReasons.join(" ")}
      </p>
      {suggestion.cautions.length ? (
        <ul className="mt-1 list-disc pl-5 text-warning-foreground">
          {suggestion.cautions.map((caution) => (
            <li key={caution}>{caution}</li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2 text-muted-on-tint">{suggestion.reason}</p>
      <Button type="button" variant="outline" className="mt-3" onClick={() => form.fill(suggestion)}>
        Fill empty fields from research
      </Button>
      <p className="mt-1 text-xs text-muted-on-tint">
        Nothing is confirmed or verified by this. Read it, then confirm the address, the evidence and the contact.
      </p>
    </section>
  );
}
