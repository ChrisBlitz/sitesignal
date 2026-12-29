"use client";

import { DecisionDialog } from "@/components/decision-dialog";
import { Button } from "@/components/ui/button";
import { allowRetry, setAutomation, setPause } from "./actions";

const WHY = [{ name: "reason", label: "Why?", type: "textarea" as const }];

export function AutomationSwitch({ enabled }: { enabled: boolean }) {
  const label = enabled ? "Turn off automatic delivery" : "Turn on automatic delivery";
  return (
    <DecisionDialog
      key={label}
      trigger={<Button variant="outline">{label}</Button>}
      title={`${label}?`}
      description={
        enabled
          ? "No report will be sent on schedule until it is turned on again. You can still send by hand."
          : "Reports that are due will be emailed to customers on schedule, without anyone reviewing them first."
      }
      confirmLabel={enabled ? "Turn off" : "Turn on"}
      fields={WHY}
      action={(values) => setAutomation({ enabled: !enabled }, values)}
    />
  );
}

export function PauseButton({ companyId, paused }: { companyId: string; paused: boolean }) {
  const label = paused ? "Resume automatic delivery" : "Pause automatic delivery";
  return (
    <DecisionDialog
      key={label}
      trigger={<Button variant="outline">{label}</Button>}
      title={`${label}?`}
      description={
        paused
          ? "This customer's due reports will be sent on schedule again."
          : "Nothing will be sent to this customer on schedule until you resume. You can still send by hand."
      }
      confirmLabel={paused ? "Resume" : "Pause"}
      fields={WHY}
      action={(values) => setPause({ companyId, paused: !paused }, values)}
    />
  );
}

export function AllowRetryButton({ companyId }: { companyId: string }) {
  return (
    <DecisionDialog
      trigger={<Button variant="outline">Try automatically again</Button>}
      title="Try automatically again?"
      description="The next run will try this company again, under the same rules as any send."
      confirmLabel="Allow"
      action={() => allowRetry({ companyId })}
    />
  );
}
