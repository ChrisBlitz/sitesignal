"use client";

import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";

export default function CustomerError({ retry }: { error: Error; retry: () => void }) {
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
