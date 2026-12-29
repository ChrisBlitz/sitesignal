"use client";

import { DecisionDialog } from "@/components/decision-dialog";
import { Button } from "@/components/ui/button";
import { setBlock } from "./actions";

export function BlockButton({
  companyId,
  name,
  blocked,
}: {
  companyId: string;
  name: string;
  blocked: boolean;
}) {
  const label = blocked ? "Unblock" : "Block";
  return (
    <DecisionDialog
      trigger={<Button variant="outline">{label} company</Button>}
      title={`${label} ${name}?`}
      description={
        blocked
          ? "Service is no longer held back by hand. Subscription and matching rules still apply."
          : "It gets no new leads or reports while blocked. Its user can still sign in, and sees that the account is on hold, not your reason. Its subscription won't renew, even if you unblock it later."
      }
      confirmLabel={label}
      fields={[{ name: "reason", label: `Why you're ${label.toLowerCase()}ing it`, type: "textarea" }]}
      action={(values) => setBlock({ companyId, block: !blocked }, values)}
    />
  );
}
