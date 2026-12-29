"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { reviewCountyChange } from "./actions";

export function ReviewChange({ id }: { id: string }) {
  const [error, setError] = useState("");
  const [busy, startTransition] = useTransition();
  const router = useRouter();

  const review = () =>
    startTransition(async () => {
      try {
        const result = await reviewCountyChange(id);
        setError("error" in result ? result.error : "");
        router.refresh();
      } catch {
        setError("Couldn't confirm that. Reload the page to check.");
      }
    });

  return (
    <div className="grid justify-items-start gap-2">
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
      <Button variant="outline" disabled={busy} onClick={review}>
        {busy ? "Saving…" : "Mark reviewed"}
      </Button>
    </div>
  );
}
