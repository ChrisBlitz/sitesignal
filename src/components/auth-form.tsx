"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import type { FieldValues, UseFormReturn, Path } from "react-hook-form";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/app/(auth)/actions";

const subscribe = () => () => {};

export interface AuthFieldConfig<Values> {
  name: Path<Values & FieldValues>;
  label: string;
  type?: "text" | "email" | "password";
  autoComplete: string;
  hint?: string;
}

/** The shared shell for sign-in style forms: validation, pending, error and success states. */
export function AuthForm<Values extends FieldValues>({
  form,
  fields,
  action,
  submitLabel,
  success,
}: {
  form: UseFormReturn<Values>;
  fields: AuthFieldConfig<Values>[];
  action: (values: Values) => Promise<ActionResult>;
  submitLabel: string;
  success?: ReactNode;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // The button stays off until the page is interactive.
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const { errors, isSubmitting } = form.formState;

  if (done) {
    return (
      <div role="status" className="rounded-lg border bg-surface p-4">
        {success}
      </div>
    );
  }

  return (
    <form
      // "post" keeps passwords out of the address bar if the form is sent before it is interactive.
      method="post"
      noValidate
      className="grid gap-4"
      onSubmit={form.handleSubmit(async (values) => {
        setMessage(null);
        const result = await action(values);
        // A successful action may redirect instead of returning.
        if (!result) return;
        if (result.ok) setDone(true);
        else setMessage(result.error);
      })}
    >
      {message ? (
        <p role="alert" className="rounded-md border border-error/30 bg-error-surface px-3 py-2 text-destructive">
          {message}
        </p>
      ) : null}

      {fields.map((field) => {
        const error = errors[field.name]?.message as string | undefined;
        return (
          <FormField key={field.name} id={field.name} label={field.label} hint={field.hint} error={error}>
            <Input
              id={field.name}
              type={field.type ?? "text"}
              autoComplete={field.autoComplete}
              aria-invalid={error ? true : undefined}
              aria-describedby={error || field.hint ? `${field.name}-message` : undefined}
              {...form.register(field.name)}
            />
          </FormField>
        );
      })}

      <Button type="submit" disabled={!ready || isSubmitting}>
        {isSubmitting ? "One moment…" : submitLabel}
      </Button>
    </form>
  );
}
