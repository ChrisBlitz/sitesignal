"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch, type FieldPath } from "react-hook-form";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { PROJECT_TYPES } from "@/lib/domain";
import { EARLIEST_ISSUE_DATE, permitSchema, type Permit, type PermitInput } from "@/lib/validation/permit";

const subscribe = () => () => {};

/** Nothing is pre-filled, so no value is ever saved without being read off the permit. */
const BLANK: PermitInput = {
  permitNumber: "",
  issuingAuthorityId: "",
  address: "",
  city: "",
  countyId: "",
  projectType: "" as PermitInput["projectType"],
  issueDate: "",
  applicant: "",
  description: "",
  sourceUrl: "",
};

export function PermitForm({
  counties,
  authorities,
  needsReason = false,
  today,
  save,
  submitLabel,
  cancelHref,
  initial = BLANK,
}: {
  counties: { id: string; name: string }[];
  authorities: { id: string; name: string }[];
  /** A correction: the change is saved only with a reason. */
  needsReason?: boolean;
  today: string;
  /** A server action. It redirects on success and returns only an error. */
  save: (input: PermitInput, reason: string) => Promise<{ error: string }>;
  submitLabel: string;
  cancelHref: string;
  initial?: PermitInput;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const form = useForm<PermitInput, unknown, Permit>({
    resolver: zodResolver(permitSchema),
    defaultValues: initial,
  });
  const { errors, isSubmitting } = form.formState;
  // The official name is too long for the closed dropdown, so it is also written out below it.
  const chosen = useWatch({ control: form.control, name: "issuingAuthorityId" });
  const authorityName = authorities.find((authority) => authority.id === chosen)?.name;

  const field = (name: FieldPath<PermitInput>, hasHint = false) => ({
    id: name,
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] || hasHint ? `${name}-message` : undefined,
    ...form.register(name),
  });
  const error = (name: FieldPath<PermitInput>) => errors[name]?.message;

  return (
    <form
      method="post"
      noValidate
      className="grid max-w-2xl gap-4"
      onSubmit={form.handleSubmit(async () => {
        setMessage(null);
        // The server validates the raw values again. Success redirects.
        const result = await save(form.getValues(), reason);
        if (result) setMessage(result.error);
      })}
    >
      {message ? (
        <p role="alert" className="rounded-md border border-error/30 bg-error-surface px-3 py-2 text-destructive">
          {message}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
        <FormField id="permitNumber" label="Permit number" error={error("permitNumber")}>
          <Input {...field("permitNumber")} className="font-mono" autoComplete="off" />
        </FormField>
        <FormField
          id="issuingAuthorityId"
          label="Issuing authority"
          hint={authorityName}
          error={error("issuingAuthorityId")}
        >
          <NativeSelect {...field("issuingAuthorityId", Boolean(authorityName))} className="w-full">
            <NativeSelectOption value="">Choose an authority</NativeSelectOption>
            {authorities.map((authority) => (
              <NativeSelectOption key={authority.id} value={authority.id}>
                {authority.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FormField>
      </div>

      <FormField id="address" label="Property address" hint="Street and suite." error={error("address")}>
        <Input {...field("address", true)} autoComplete="off" />
      </FormField>

      <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
        <FormField id="city" label="City" error={error("city")}>
          <Input {...field("city")} autoComplete="off" />
        </FormField>
        <FormField id="countyId" label="County" error={error("countyId")}>
          <NativeSelect {...field("countyId")} className="w-full">
            <NativeSelectOption value="">Choose a county</NativeSelectOption>
            {counties.map((county) => (
              <NativeSelectOption key={county.id} value={county.id}>
                {county.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="projectType" label="Project type" error={error("projectType")}>
          <NativeSelect {...field("projectType")} className="w-full">
            <NativeSelectOption value="">Choose a project type</NativeSelectOption>
            {Object.entries(PROJECT_TYPES).map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="issueDate" label="Issue date" error={error("issueDate")}>
          <Input {...field("issueDate")} type="date" min={EARLIEST_ISSUE_DATE} max={today} />
        </FormField>
      </div>

      <FormField
        id="applicant"
        label="Applicant"
        hint="Optional. Leave empty if the permit doesn't say."
        error={error("applicant")}
      >
        <Input {...field("applicant", true)} autoComplete="off" />
      </FormField>
      <FormField id="description" label="Description" hint="Copy it from the permit." error={error("description")}>
        <Textarea {...field("description", true)} rows={4} />
      </FormField>
      <FormField id="sourceUrl" label="Source link" hint="Where this permit can be checked." error={error("sourceUrl")}>
        <Input {...field("sourceUrl", true)} type="url" inputMode="url" placeholder="https://" />
      </FormField>

      {needsReason ? (
        <FormField id="reason" label="Reason for the correction" hint="Saved in the permit's history.">
          <Textarea
            id="reason"
            rows={2}
            maxLength={500}
            required
            aria-describedby="reason-message"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </FormField>
      ) : null}

      <div className="flex gap-2">
        <Button type="submit" disabled={!ready || isSubmitting}>
          {isSubmitting ? "Saving…" : submitLabel}
        </Button>
        <Button asChild variant="outline">
          <Link href={cancelHref}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
