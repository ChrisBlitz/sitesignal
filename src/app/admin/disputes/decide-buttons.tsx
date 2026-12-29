"use client";

import { DecisionDialog } from "@/components/decision-dialog";
import { Button } from "@/components/ui/button";
import { decideDispute } from "./actions";

export function DecideButtons({
  id,
  business,
  company,
}: {
  id: string;
  business: string;
  company: string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {(
        [
          [
            "confirmed",
            "Confirm",
            "Confirm dispute",
            `The lead stops counting for ${company} only. To stop it counting for everyone, mark the lead incorrect as well.`,
          ],
          ["rejected", "Reject", "Reject dispute", `The lead keeps counting for ${company}.`],
        ] as const
      ).map(([outcome, label, confirm, description]) => (
        <DecisionDialog
          key={outcome}
          trigger={
            <Button variant="outline" aria-label={`${label} ${company}'s dispute of ${business}`}>
              {label}
            </Button>
          }
          title={`${label} this dispute`}
          description={`${description} This can't be changed afterwards.`}
          confirmLabel={confirm}
          fields={[
            {
              name: "message",
              label: "Message to the customer",
              type: "textarea",
              hint: "They see this.",
            },
          ]}
          action={(values) => decideDispute({ id, outcome }, values)}
        />
      ))}
    </div>
  );
}
