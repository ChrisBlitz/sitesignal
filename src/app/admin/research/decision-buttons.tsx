"use client";

import type { ReactNode } from "react";
import { DecisionDialog, type DecisionField } from "@/components/decision-dialog";
import { markIncorrect, reopenResearch, setAside } from "./decisions";

type Where = { permitId: string; seen: string | null };

const reasonField = (label: string): DecisionField => ({
  name: "reason",
  label,
  type: "textarea",
});

export function EarlyWatchButton({
  where,
  trigger,
  saved,
  today,
}: {
  where: Where;
  trigger: ReactNode;
  /** The details already held, when changing them. */
  saved?: { waiting_reason: string; estimated_opening: string; recheck_on: string } | null;
  today: string;
}) {
  return (
    <DecisionDialog
      trigger={trigger}
      title={saved ? "Change Early Watch details" : "Move to Early Watch"}
      description="For a real prospect that is too early. It doesn't count towards any guarantee."
      confirmLabel={saved ? "Save details" : "Move to Early Watch"}
      fields={[
        {
          name: "waitingReason",
          label: "Why it's waiting",
          type: "textarea",
          defaultValue: saved?.waiting_reason,
        },
        {
          name: "estimatedOpening",
          label: "Estimated opening",
          type: "text",
          hint: "Optional. Always shown as an estimate.",
          defaultValue: saved?.estimated_opening,
        },
        {
          name: "recheckOn",
          label: "Check again on",
          type: "date",
          min: today,
          defaultValue: saved?.recheck_on,
        },
      ]}
      action={(values) => setAside(where, "early_watch", values)}
    />
  );
}

export function NotRelevantButton({ where, trigger }: { where: Where; trigger: ReactNode }) {
  return (
    <DecisionDialog
      trigger={trigger}
      title="Mark not relevant"
      description="It leaves the research queue. You can bring it back later."
      confirmLabel="Mark not relevant"
      fields={[reasonField("Why it isn't relevant")]}
      action={(values) => setAside(where, "not_relevant", values)}
    />
  );
}

export function ReopenButton({
  where,
  trigger,
  qualified,
  sent,
}: {
  where: Where;
  trigger: ReactNode;
  qualified: boolean;
  /** Already sent to a company. */
  sent?: boolean;
}) {
  return (
    <DecisionDialog
      trigger={trigger}
      title={qualified ? "Reopen this lead" : "Return to research"}
      description={
        sent
          ? "It goes back to In research. Companies that received it keep their copy as sent, and no new company can get it until it is qualified again."
          : qualified
            ? "It goes back to In research and stops counting until it is qualified again."
          : "It goes back to the research queue."
      }
      confirmLabel={qualified ? "Reopen lead" : "Return to research"}
      fields={qualified ? [reasonField("Why you're reopening it")] : []}
      action={(values) => reopenResearch(where, values)}
    />
  );
}

export function IncorrectButton({
  where,
  business,
  trigger,
  from,
}: {
  where: { permitId: string; leadId: string; seen: string };
  business: string;
  trigger: ReactNode;
  from?: "list";
}) {
  return (
    <DecisionDialog
      trigger={trigger}
      title={`Mark ${business} incorrect`}
      description="Use this when the lead is materially wrong. It stops counting for every company, and its history is kept."
      confirmLabel="Mark incorrect"
      fields={[reasonField("What is wrong")]}
      action={(values) => markIncorrect(where, values, from)}
    />
  );
}
