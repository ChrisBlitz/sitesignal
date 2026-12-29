"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { Problem } from "../research/action-results";

const subscribe = () => () => {};

/** A button for one action, with its failure said beside it. */
export function ActionButton({
  action,
  label,
  busyLabel,
  describe,
}: {
  action: () => Promise<Problem | undefined>;
  label: string;
  busyLabel: string;
  /** Tells same-named buttons apart. */
  describe?: string;
}) {
  const [busy, start] = useTransition();
  const [message, setMessage] = useState("");
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  return (
    <div className="grid justify-items-start gap-1">
      <Button
        variant="outline"
        className="phone:min-h-11"
        disabled={!ready || busy}
        aria-label={describe ? `${label}: ${describe}` : undefined}
        onClick={() =>
          start(async () => {
            const problem = await action().catch(() => ({ error: "Nothing was changed. Try again in a minute." }));
            setMessage(problem?.error ?? "Done.");
          })
        }
      >
        {busy ? busyLabel : label}
      </Button>
      <p role="status" className="text-xs">
        {busy ? "" : message}
      </p>
    </div>
  );
}
