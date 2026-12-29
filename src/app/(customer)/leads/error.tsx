"use client";

import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";

export default function LeadsError({ retry }: { error: Error; retry: () => void }) {
  return (
    <ErrorState
      title="We couldn't load your leads"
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
