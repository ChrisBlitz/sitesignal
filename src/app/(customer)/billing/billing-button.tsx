"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { manageBilling, subscribe } from "./actions";

const ACTIONS = {
  subscribe: { run: subscribe, label: "Subscribe" },
  manage: { run: manageBilling, label: "Manage billing in Stripe" },
};

export function BillingButton({ action }: { action: keyof typeof ACTIONS }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const { run, label } = ACTIONS[action];
  return (
    <div className="grid justify-items-start gap-2">
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError("");
            // Success leaves for Stripe, so only a refusal comes back.
            const result = await run();
            if (result?.error) setError(result.error);
          })
        }
      >
        {pending ? "Opening…" : label}
      </Button>
      <p role="alert" className="text-destructive empty:hidden">
        {error}
      </p>
    </div>
  );
}
