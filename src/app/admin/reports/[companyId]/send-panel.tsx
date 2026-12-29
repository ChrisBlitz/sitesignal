"use client";

import { useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DecisionDialog } from "@/components/decision-dialog";
import { Button } from "@/components/ui/button";
import { resolve, retry, send } from "../actions";

type Result = Awaited<ReturnType<typeof send>>;

/** Runs a send and keeps what happened on screen. */
function useSending() {
  const [result, setResult] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  const run = (attempt: () => Promise<Result>) => {
    if (pending) return;
    setResult(null);
    start(async () => {
      try {
        setResult(await attempt());
      } catch {
        setResult({
          error: "We lost contact while sending. Reload the page to see what happened.",
        });
      }
    });
  };
  return { result, pending, run };
}

function Outcome({ result }: { result: Result | null }) {
  return (
    <>
      <p role="status" className="text-success">
        {result && "sent" in result ? "Sent. The leads are now in the customer's account." : ""}
      </p>
      {result && "error" in result ? (
        <p role="alert" className="text-destructive">
          {result.error}
        </p>
      ) : null}
    </>
  );
}

/**
 * Stays mounted whether or not there is anything to send, so the result of the
 * last send stays readable.
 */
export function SendPanel({
  companyId,
  ready,
  blocked,
}: {
  companyId: string;
  /** Present when there is a report to send. */
  ready: { fingerprint: string; leads: number; to: string } | null;
  /** Why it can't be sent from this server, when it can't. */
  blocked: string | null;
}) {
  const { result, pending, run } = useSending();
  return (
    <div className="grid justify-items-start gap-2">
      {ready && blocked ? <p className="text-warning-foreground">{blocked}</p> : null}
      {ready && !blocked ? (
        <ConfirmDialog
          trigger={<Button disabled={pending}>{pending ? "Sending…" : "Send report"}</Button>}
          title="Send this report?"
          description={`${ready.leads} ${ready.leads === 1 ? "lead" : "leads"} will be emailed to ${ready.to}. This can't be undone.`}
          confirmLabel="Send"
          onConfirm={() => run(() => send({ companyId, fingerprint: ready.fingerprint }))}
        />
      ) : null}
      <Outcome result={result} />
    </div>
  );
}

export function OpenSend({
  sendId,
  accepted,
}: {
  sendId: string;
  /** The email service's signed notification says it took this one. */
  accepted: boolean;
}) {
  const { result, pending, run } = useSending();
  const settle = accepted
    ? ({
        sent: true,
        label: "Mark as sent",
        description: "The email service confirmed it accepted this. The leads become the customer's.",
      } as const)
    : ({
        sent: false,
        label: "Mark as not sent",
        description:
          "Only if the email service shows it never received it. The leads can then go in a new report.",
      } as const);
  return (
    <div className="grid justify-items-start gap-2">
      <p className="text-xs text-muted-foreground">
        {accepted
          ? "The email service confirmed it accepted this email."
          : "It can only be marked as sent once the email service confirms it accepted it."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending} onClick={() => run(() => retry({ sendId }))}>
          {pending ? "Sending…" : "Try again"}
        </Button>
        <DecisionDialog
          key={settle.label}
          trigger={<Button variant="outline">{settle.label}</Button>}
          title={settle.label}
          description={`${settle.description} This can't be changed afterwards.`}
          confirmLabel={settle.label}
          fields={[
            { name: "note", label: "What happened", type: "textarea" },
            { name: "evidence", label: "How you checked", type: "textarea" },
          ]}
          action={(values) => resolve({ sendId, sent: settle.sent }, values)}
        />
      </div>
      <Outcome result={result} />
    </div>
  );
}
