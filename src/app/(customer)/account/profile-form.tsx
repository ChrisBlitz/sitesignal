"use client";

import { useState, useTransition, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useUnsavedWarning } from "@/components/use-unsaved-warning";
import { saveProfile } from "./actions";

export function ProfileForm({ name, email }: { name: string; email: string }) {
  const [value, setValue] = useState(name);
  const [kept, setKept] = useState(name);
  const [message, setMessage] = useState<{ error?: string; saved?: boolean }>({});
  const [saving, start] = useTransition();
  const dirty = value !== kept;
  useUnsavedWarning(dirty);

  function submit(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      try {
        const result = await saveProfile({ name: value });
        if (result.name === undefined) return setMessage({ error: result.error });
        // The server trims it, so show what was kept.
        setValue(result.name);
        setKept(result.name);
        setMessage({ saved: true });
      } catch {
        setMessage({ error: "Nothing was saved. Check your connection and try again." });
      }
    });
  }

  return (
    <form onSubmit={submit} noValidate className="grid max-w-md gap-4">
      <FormField id="name" label="Name" error={message.error}>
        <Input
          id="name"
          value={value}
          autoComplete="name"
          maxLength={200}
          aria-describedby={message.error ? "name-message" : undefined}
          aria-invalid={message.error ? true : undefined}
          onChange={(event) => {
            setValue(event.target.value);
            setMessage({});
          }}
        />
      </FormField>
      <FormField id="email" label="Email" hint="The address you sign in with. Reports go to it.">
        <Input id="email" value={email} readOnly aria-describedby="email-message" />
      </FormField>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={saving || !dirty}>
          {saving ? "Saving…" : "Save changes"}
        </Button>
        <p role="status" className="text-muted-foreground">
          {message.saved ? "Saved." : ""}
        </p>
      </div>
    </form>
  );
}
