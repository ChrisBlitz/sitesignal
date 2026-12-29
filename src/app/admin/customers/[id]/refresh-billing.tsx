"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { refreshBilling } from "../actions";

export function RefreshBilling({ companyId }: { companyId: string }) {
  const [message, setMessage] = useState<{ error?: string; done?: boolean }>({});
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="status" className={message.error ? "text-destructive" : "text-muted-foreground"}>
        {message.error ?? (message.done ? "Up to date." : "")}
      </p>
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => start(async () => setMessage(await refreshBilling(companyId)))}
      >
        {pending ? "Reading Stripe…" : "Refresh from Stripe"}
      </Button>
    </div>
  );
}
