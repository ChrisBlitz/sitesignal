"use client";

import { DecisionDialog } from "@/components/decision-dialog";
import { Button } from "@/components/ui/button";
import { setAutoMatching } from "./actions";

export function MatchingSwitch({ enabled }: { enabled: boolean }) {
  const label = enabled ? "Turn off automatic matching" : "Turn on automatic matching";
  return (
    <DecisionDialog
      key={label}
      trigger={
        <Button variant="outline" className="phone:min-h-11">
          {label}
        </Button>
      }
      title={`${label}?`}
      description={
        enabled
          ? "Qualified leads will wait on the Matching screen until you assign them."
          : "The daily run will assign qualified leads to eligible customers without asking you. You are still asked when more companies are eligible than a lead has spots."
      }
      confirmLabel={enabled ? "Turn off" : "Turn on"}
      fields={[{ name: "reason", label: "Why?", type: "textarea" }]}
      action={(values) => setAutoMatching({ enabled: !enabled }, values)}
    />
  );
}
