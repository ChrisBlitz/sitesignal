"use client";

import { createContext, useContext } from "react";
import { Button } from "@/components/ui/button";
import type { Suggestion } from "@/lib/research/suggest";
import type { ContactType } from "@/lib/validation/contact";

/** Provided by the research form, so what was researched can be put into it. */
export const LeadForm = createContext<{
  useName: (name: string) => void;
  useContact: (type: ContactType, value: string, sourceUrl: string) => void;
  fill: (suggestion: Suggestion) => void;
} | null>(null);

/** Fills in the name only. Address, contacts and evidence are still confirmed by hand. */
export function UseNameButton({ name }: { name: string }) {
  const form = useContext(LeadForm);
  if (!form) return null;
  return (
    <Button type="button" variant="outline" aria-label={`Use this name: ${name}`} onClick={() => form.useName(name)}>
      Use this name
    </Button>
  );
}

/** Fills in a phone or email as unchecked. Verifying it is still a call or a reply. */
export function UseContactButton({ type, value, sourceUrl }: { type: ContactType; value: string; sourceUrl: string }) {
  const form = useContext(LeadForm);
  if (!form) return null;
  return (
    <Button
      type="button"
      variant="outline"
      aria-label={`Use on lead: ${value}`}
      onClick={() => form.useContact(type, value, sourceUrl)}
    >
      Use on lead
    </Button>
  );
}
