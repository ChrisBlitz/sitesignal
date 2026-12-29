"use client";

import { useState, useTransition, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useUnsavedWarning } from "@/components/use-unsaved-warning";
import { saveIntro } from "../actions";

export function IntroForm({
  companyId,
  version,
  intro,
}: {
  companyId: string;
  version: number;
  intro: string;
}) {
  const [value, setValue] = useState(intro);
  const [kept, setKept] = useState(intro);
  const [message, setMessage] = useState<{ error?: string; saved?: boolean }>({});
  const [saving, start] = useTransition();
  const dirty = value !== kept;
  useUnsavedWarning(dirty);

  function submit(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      try {
        const result = await saveIntro({ companyId, version }, { intro: value });
        setMessage(result);
        // The server trims it, so show what was kept.
        if (result.saved) {
          setValue(value.trim());
          setKept(value.trim());
        }
      } catch {
        setMessage({ error: "Nothing was saved. Check your connection and try again." });
      }
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-2">
      <FormField
        id="intro"
        label="Introduction (optional)"
        hint="Added above the leads in the email."
        error={message.error}
      >
        <Textarea
          id="intro"
          value={value}
          maxLength={1000}
          aria-describedby="intro-message"
          aria-invalid={message.error ? true : undefined}
          onChange={(event) => {
            setValue(event.target.value);
            setMessage({});
          }}
        />
      </FormField>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="outline" disabled={saving || !dirty}>
          {saving ? "Saving" : "Save introduction"}
        </Button>
        <p role="status" className="text-xs text-muted-foreground">
          {message.saved && !dirty ? "Saved. The preview includes it." : ""}
          {dirty ? "Save to see it in the preview." : ""}
        </p>
      </div>
    </form>
  );
}
