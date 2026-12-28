"use client";

import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";

/** Keeps the sidebar in place when one admin screen fails to load. */
export default function AdminError({ retry }: { error: Error; retry: () => void }) {
  return (
    <ErrorState
      title="We couldn't load this page"
      action={
        <Button variant="outline" onClick={() => retry()}>
          Try again
        </Button>
      }
    >
      Your data is safe. Try again in a moment.
    </ErrorState>
  );
}
