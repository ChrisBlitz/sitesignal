"use client";

import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-10">
      <ErrorState
        title="We couldn't load this page"
        action={
          <Button variant="outline" onClick={reset}>
            Try again
          </Button>
        }
      >
        Your data is safe. Try again in a moment.
      </ErrorState>
    </main>
  );
}
