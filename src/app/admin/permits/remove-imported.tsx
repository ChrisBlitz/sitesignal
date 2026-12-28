"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { removeImported } from "./actions";

/**
 * Asks for a reason before removing still-New imported permits. Nothing is
 * deleted: the records are kept and the removal is written to their history.
 */
export function RemoveImported({
  target,
  label,
}: {
  target: { importId: string } | { permitId: string };
  /** Null once nothing is left to remove. The success message stays. */
  label: string | null;
}) {
  const id = `remove-${"importId" in target ? target.importId : target.permitId}`;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, startTransition] = useTransition();
  const router = useRouter();

  const remove = () =>
    startTransition(async () => {
      try {
        const result = await removeImported(target, reason);
        if ("error" in result) return setMessage({ error: true, text: result.error });
        setOpen(false);
        setReason("");
        setMessage({
          error: false,
          text: `Removed ${result.removed} ${result.removed === 1 ? "permit" : "permits"}.`,
        });
        router.refresh();
      } catch {
        setMessage({ error: true, text: "Couldn't confirm the removal. Reload the page to check." });
      }
    });

  return (
    <div className="grid gap-2">
      {message ? (
        <p
          role={message.error ? "alert" : "status"}
          className={message.error ? "text-destructive" : "text-muted-foreground"}
        >
          {message.text}
        </p>
      ) : null}
      {open ? (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            remove();
          }}
        >
          <FormField id={id} label="Reason for removing" hint="Saved in each permit's history.">
            <Textarea
              id={id}
              rows={2}
              maxLength={500}
              required
              autoFocus
              aria-describedby={`${id}-message`}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" disabled={busy || !reason.trim()}>
              {busy ? "Removing…" : "Confirm removal"}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : label === null ? (
        <p className="text-muted-foreground">Nothing left to remove.</p>
      ) : (
        <div>
          <Button
            variant="outline"
            onClick={() => {
              setMessage(null);
              setOpen(true);
            }}
          >
            {label}
          </Button>
        </div>
      )}
    </div>
  );
}
