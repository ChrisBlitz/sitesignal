"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { FormField } from "@/components/form-field";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

export interface DecisionField {
  name: string;
  label: string;
  type: "text" | "textarea" | "date" | "select" | "checkbox";
  /** The choices of a select. */
  options?: { value: string; label: string }[];
  hint?: string;
  defaultValue?: string;
  min?: string;
}

type Problem = { error: string; fields?: Record<string, string>; otherPermitId?: string };

/** A confirmation that can ask for a reason. It stays open until the action succeeds. */
export function DecisionDialog({
  trigger,
  title,
  description,
  confirmLabel,
  fields = [],
  action,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  fields?: DecisionField[];
  action: (values: Record<string, string>) => Promise<Problem | undefined>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setProblem(null);
      }}
    >
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      {/* Scrolls on a short screen, so the buttons stay reachable. */}
      <AlertDialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        // Start in the first field. With none, focus stays on Cancel, the safe choice.
        onOpenAutoFocus={(event) => {
          if (!fields.length) return;
          event.preventDefault();
          (event.currentTarget as HTMLElement).querySelector<HTMLElement>("input, textarea, select")?.focus();
        }}
      >
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            // The dialog sits outside the page in the DOM, but React would still
            // pass the submit up to a form around its trigger.
            event.stopPropagation();
            const data = new FormData(event.currentTarget);
            const values = Object.fromEntries(
              fields.map((field) => [field.name, String(data.get(field.name) ?? "")]),
            );
            setProblem(null);
            startTransition(async () => {
              const result = await action(values);
              if (result) setProblem(result);
              else setOpen(false);
            });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription>{description}</AlertDialogDescription>
          </AlertDialogHeader>
          {fields.map((field) => {
            const fieldId = `${id}-${field.name}`;
            const error = problem?.fields?.[field.name];
            const Control = field.type === "textarea" ? Textarea : Input;
            const described = {
              "aria-invalid": error ? true : undefined,
              "aria-describedby": error || field.hint ? `${fieldId}-message` : undefined,
            };
            if (field.type === "checkbox") {
              return (
                <div key={field.name}>
                  <label htmlFor={fieldId} className="flex min-h-11 items-center gap-2">
                    <input id={fieldId} name={field.name} type="checkbox" className="size-4" {...described} />
                    {field.label}
                  </label>
                  {error ? (
                    <p id={`${fieldId}-message`} className="text-xs text-destructive">
                      {error}
                    </p>
                  ) : null}
                </div>
              );
            }
            return (
              <FormField
                key={field.name}
                id={fieldId}
                label={field.label}
                hint={field.hint}
                error={error}
              >
                {field.type === "select" ? (
                  <NativeSelect
                    id={fieldId}
                    name={field.name}
                    className="w-full"
                    defaultValue={field.defaultValue}
                    {...described}
                  >
                    {field.options?.map((option) => (
                      <NativeSelectOption key={option.value} value={option.value}>
                        {option.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                ) : (
                <Control
                  id={fieldId}
                  name={field.name}
                  type={field.type === "textarea" ? undefined : field.type}
                  min={field.min}
                  defaultValue={field.defaultValue}
                  autoComplete="off"
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error || field.hint ? `${fieldId}-message` : undefined}
                />
                )}
              </FormField>
            );
          })}
          {problem ? (
            <p role="alert" className="text-destructive">
              {problem.error}
              {problem.otherPermitId ? (
                <>
                  {" "}
                  <Link href={`/admin/research/${problem.otherPermitId}`} className="underline">
                    Open that lead
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : confirmLabel}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
