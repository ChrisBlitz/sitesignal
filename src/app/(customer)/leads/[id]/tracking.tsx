"use client";

import { useRef, useState, useTransition } from "react";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/ui/statuses";
import { addNote, setLeadStatus } from "../actions";

/** Status saves as it is chosen, one save at a time, so the last choice wins. */
function useStatus(id: string, initial: LeadStatus) {
  const [chosen, setChosen] = useState(initial);
  const [message, setMessage] = useState<{ error?: string; undo?: LeadStatus }>({});
  const [saving, setSaving] = useState(false);
  /** What the server last confirmed, and what is wanted now. */
  const saved = useRef(initial);
  const wanted = useRef(initial);
  const busy = useRef(false);

  async function choose(next: LeadStatus) {
    wanted.current = next;
    setChosen(next);
    setMessage({});
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    const before = saved.current;
    let error: string | undefined;
    while (!error && saved.current !== wanted.current) {
      const result = await setLeadStatus({ id, from: saved.current, to: wanted.current }).catch(
        () => ({ error: "Nothing was saved. Check your connection and try again." }),
      );
      if ("current" in result) saved.current = result.current;
      error = result.error;
    }
    busy.current = false;
    setSaving(false);
    wanted.current = saved.current;
    setChosen(saved.current);
    setMessage(error ? { error } : before === saved.current ? {} : { undo: before });
  }

  return { chosen, choose, message, saving };
}

export function Tracking({
  id,
  status,
  notes,
}: {
  id: string;
  status: LeadStatus;
  notes: { id: number; body: string; on: string }[];
}) {
  const { chosen, choose, message, saving } = useStatus(id, status);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");
  const [adding, startAdding] = useTransition();

  return (
    <aside aria-label="Lead tracking" className="min-w-0 rounded-lg border p-4">
      <fieldset>
        <legend className="mb-2 font-semibold">Lead tracking</legend>
        {Object.entries(LEAD_STATUSES).map(([value, mark]) => (
          <label
            key={value}
            className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 has-checked:bg-tint phone:min-h-11"
          >
            <input
              type="radio"
              name="status"
              value={value}
              checked={chosen === value}
              onChange={() => choose(value as LeadStatus)}
              className="size-4 accent-primary"
            />
            <StatusMark status={mark} />
          </label>
        ))}
      </fieldset>
      <p role="status" className="mt-2 text-xs text-muted-foreground empty:hidden">
        {saving
          ? "Saving…"
          : message.undo
            ? `Saved: ${LEAD_STATUSES[chosen].label}.`
            : null}
        {!saving && message.undo ? (
          <Button
            variant="link"
            className="ml-2 h-auto p-0 text-xs phone:min-h-11"
            onClick={() => choose(message.undo!)}
          >
            Undo
          </Button>
        ) : null}
      </p>
      {message.error ? (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {message.error}
        </p>
      ) : null}

      <form
        noValidate
        className="mt-4 grid gap-2 border-t pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          setNoteError("");
          startAdding(async () => {
            const result = await addNote(id, { body: note });
            if (result.error) setNoteError(result.error);
            else setNote("");
          });
        }}
      >
        <label htmlFor="note" className="font-semibold">
          Notes
        </label>
        <Textarea
          id="note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Who you spoke to, what's next"
          aria-invalid={noteError ? true : undefined}
          aria-describedby={noteError ? "note-error" : undefined}
        />
        {noteError ? (
          <p id="note-error" role="alert" className="text-xs text-destructive">
            {noteError}
          </p>
        ) : null}
        <Button type="submit" variant="outline" disabled={adding}>
          {adding ? "Adding…" : "Add note"}
        </Button>
        <p className="text-xs text-muted-foreground">Only your company can see your notes.</p>
      </form>
      {notes.length ? (
        <ul aria-label="Your notes" className="mt-3 grid gap-3">
          {notes.map((entry) => (
            <li key={entry.id}>
              <p className="whitespace-pre-line wrap-anywhere">{entry.body}</p>
              <p className="text-xs text-muted-foreground">{entry.on}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </aside>
  );
}
