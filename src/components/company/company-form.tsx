"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useUnsavedWarning } from "@/components/use-unsaved-warning";
import { EMPLOYEE_RANGES, SPECIALTIES } from "@/lib/domain";
import { companySettingsSchema, type CompanySettings } from "@/lib/validation/company";
import { saveCompany } from "./actions";

const subscribe = () => () => {};

export interface County {
  id: string;
  name: string;
  is_live: boolean;
}

/** The towns a county covers, to help an owner recognise it. */
const TOWNS: Record<string, string> = {
  Loudoun: "Ashburn, Sterling, Leesburg, Purcellville and nearby",
};

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-6 border-t py-6 compact:grid-cols-1 compact:gap-3">
      <div>
        <h2 className="text-section font-semibold">{title}</h2>
        <p className="text-muted-foreground">{hint}</p>
      </div>
      <div className="grid max-w-xl content-start gap-4">{children}</div>
    </section>
  );
}

function Choice({
  id,
  label,
  hint,
  checked,
  invalid,
  describedBy,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  invalid: boolean;
  describedBy?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start gap-3 phone:min-h-11">
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={checked}
        aria-invalid={invalid || undefined}
        aria-labelledby={`${id}-label`}
        aria-describedby={[hint ? `${id}-hint` : "", describedBy ?? ""].join(" ").trim() || undefined}
        onCheckedChange={(value) => onChange(value === true)}
      />
      {/* One label over both lines, so the whole block ticks the box and is tall enough to tap. */}
      <label htmlFor={id} className="block flex-1 cursor-pointer phone:min-h-11">
        <span id={`${id}-label`} className="block">
          {label}
        </span>
        {hint ? (
          <span id={`${id}-hint`} className="block text-xs text-muted-foreground">
            {hint}
          </span>
        ) : null}
      </label>
    </div>
  );
}

const toggle = (list: string[], value: string, on: boolean) =>
  // Sorted, so ticking a box off and on again isn't counted as a change.
  (on ? [...list.filter((v) => v !== value), value] : list.filter((v) => v !== value)).toSorted();

/** Company settings, and the same fields again as the last step of signing up. */
export function CompanyForm({
  mode,
  version,
  saved,
  counties,
}: {
  mode: "onboarding" | "settings";
  version: string;
  saved: CompanySettings;
  /** Every county that is covered or held, then those that can only be waited for. */
  counties: County[];
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  // The button stays off until the page is interactive.
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const form = useForm<CompanySettings>({
    resolver: zodResolver(companySettingsSchema, undefined, { raw: true }),
    defaultValues: saved,
  });
  const { errors, isSubmitting, isDirty } = form.formState;
  useUnsavedWarning(isDirty && !isSubmitting);

  const served = counties.filter((c) => c.is_live || saved.counties.includes(c.id));
  const waitable = counties.filter((c) => !c.is_live && !saved.counties.includes(c.id));
  const areaError = errors.counties?.message;
  const skillError = errors.specialties?.message;

  const field = (name: "name" | "website" | "phone", label: string, autoComplete: string) => {
    const error = errors[name]?.message;
    return (
      <FormField id={name} label={label} error={error}>
        <Input
          id={name}
          autoComplete={autoComplete}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${name}-message` : undefined}
          {...form.register(name)}
        />
      </FormField>
    );
  };

  return (
    <form
      method="post"
      noValidate
      onSubmit={form.handleSubmit(async (values) => {
        setMessage(null);
        const result = await saveCompany(values, version);
        if (!result.ok) return setMessage(result.error);
        // What was stored, which may be tidier than what was typed.
        form.reset(result.values);
        if (mode === "onboarding") router.replace("/dashboard");
      })}
    >
      {message ? (
        <p role="alert" className="mb-4 rounded-md border border-error/30 bg-error-surface px-3 py-2 text-destructive">
          {message}
        </p>
      ) : null}

      <Section title="Company profile" hint="Appears on your reports.">
        {field("name", "Company name", "organization")}
        <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
          {field("website", mode === "onboarding" ? "Website (optional)" : "Website", "url")}
          {field("phone", mode === "onboarding" ? "Phone (optional)" : "Phone", "tel")}
        </div>
        <FormField
          id="employeeRange"
          label={mode === "onboarding" ? "Employee count (optional)" : "Employee count"}
        >
          <NativeSelect id="employeeRange" className="w-full" {...form.register("employeeRange")}>
            <NativeSelectOption value="">Not given</NativeSelectOption>
            {Object.entries(EMPLOYEE_RANGES).map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FormField>
      </Section>

      <Section title="Service areas" hint="Counties where you take contracts.">
        <fieldset className="grid gap-4">
          <legend className="sr-only">Service areas</legend>
          <Controller
            control={form.control}
            name="counties"
            render={({ field: areas }) => (
              <>
                {served.map((county) => (
                  <Choice
                    key={county.id}
                    id={`county-${county.id}`}
                    label={`${county.name} County`}
                    hint={county.is_live ? TOWNS[county.name] : "Not covered at the moment."}
                    checked={areas.value.includes(county.id)}
                    invalid={Boolean(areaError)}
                    describedBy={areaError ? "counties-message" : undefined}
                    onChange={(on) => areas.onChange(toggle(areas.value, county.id, on))}
                  />
                ))}
              </>
            )}
          />
          <Controller
            control={form.control}
            name="waitlist"
            render={({ field: waiting }) => (
              <>
                {waitable.map((county) => (
                  <Choice
                    key={county.id}
                    id={`waitlist-${county.id}`}
                    label={`We serve ${county.name} County. Add us to the waitlist.`}
                    hint="We don't cover it yet, so no leads come from there."
                    checked={waiting.value.includes(county.id)}
                    invalid={false}
                    onChange={(on) => waiting.onChange(toggle(waiting.value, county.id, on))}
                  />
                ))}
              </>
            )}
          />
          {areaError ? (
            <p id="counties-message" className="text-xs text-destructive">
              {areaError}
            </p>
          ) : null}
        </fieldset>
      </Section>

      <Section title="Cleaning specialties" hint="The kinds of sites you're set up for.">
        <fieldset className="grid gap-4">
          <legend className="sr-only">Cleaning specialties</legend>
          <Controller
            control={form.control}
            name="specialties"
            render={({ field: skills }) => (
              <>
                {Object.entries(SPECIALTIES).map(([value, label]) => (
                  <Choice
                    key={value}
                    id={`specialty-${value}`}
                    label={label}
                    checked={(skills.value as string[]).includes(value)}
                    invalid={Boolean(skillError)}
                    describedBy={skillError ? "specialties-message" : undefined}
                    onChange={(on) => skills.onChange(toggle(skills.value, value, on))}
                  />
                ))}
              </>
            )}
          />
          {skillError ? (
            <p id="specialties-message" className="text-xs text-destructive">
              {skillError}
            </p>
          ) : null}
        </fieldset>
      </Section>

      <div className="flex flex-wrap items-center gap-3 border-t pt-6">
        <Button
          type="submit"
          disabled={!ready || isSubmitting || (mode === "settings" && !isDirty)}
        >
          {isSubmitting ? "Saving…" : mode === "onboarding" ? "Finish setup" : "Save changes"}
        </Button>
        {mode === "settings" ? (
          <p role="status" className="text-muted-foreground">
            {isDirty ? "You have unsaved changes." : "Everything is saved."}
          </p>
        ) : null}
      </div>
    </form>
  );
}
