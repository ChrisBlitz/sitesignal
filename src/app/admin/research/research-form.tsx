"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { cn } from "cn";
import { EvidenceMark } from "@/components/evidence-mark";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { dayOf, formatDay } from "@/lib/dates";
import { BUSINESS_TYPES, type ProjectType } from "@/lib/domain";
import type { ContactType, VerificationState } from "@/lib/validation/contact";
import {
  CONTACT_STATES,
  CONTACT_TYPES,
  DETAIL_KEYS,
  DETAIL_SOURCES,
  DETAILS,
  editContactValue,
  fillContact,
  fillSuggestion,
  editEvidence,
  effectiveDraft,
  EVIDENCE_SOURCES,
  leadSchema,
  renameBusiness,
  sameText,
  toQualification,
  type ContactDraft,
  type DetailKey,
  type DetailSource,
  type LeadDraft,
} from "@/lib/validation/lead";
import { qualificationChecklist } from "@/lib/validation/qualification";
import { saveResearch, type SaveProblem } from "./actions";
import { Checklist } from "./checklist";
import { EarlyWatchButton, IncorrectButton, NotRelevantButton } from "./decision-buttons";
import { qualifyLead, type DecisionProblem } from "./decisions";
import { PermitGrouping, type Grouping } from "./grouping";
import { LeadForm } from "./use-name";
import { useUnsavedWarning } from "@/components/use-unsaved-warning";

const subscribe = () => () => {};
const day = (instant: string) => formatDay(dayOf(new Date(instant)));

export interface Checked {
  address: string | null;
  evidence: string | null;
  contacts: Record<string, string | null>;
  details: Record<string, string | null>;
}

const CONTACT_LABELS: Record<ContactType, { value: string; status: string; verified: string }> = {
  phone: {
    value: "Business phone",
    status: "Phone status",
    verified: "A person answered and confirmed the business and its address.",
  },
  email: {
    value: "Business email",
    status: "Email status",
    verified: "A reply confirmed the business and its address.",
  },
};

export function ResearchForm({
  permitId,
  leadId,
  today,
  permitVersion,
  version,
  saved,
  checked,
  delivered,
  notice,
  group,
  facts,
  children,
}: {
  permitId: string;
  /** Null until the first draft is saved. */
  leadId: string | null;
  today: string;
  /** What a decision is checked against while there is no lead. */
  permitVersion: string;
  version: string | null;
  /** What the database holds. */
  saved: LeadDraft;
  checked: Checked | null;
  /** Already sent to a company, so it can't be set aside. */
  delivered: boolean;
  /** What the last action did, shown until something is edited. */
  notice: string | null;
  group: Grouping;
  facts: { address: string; projectType: ProjectType; issueDate: string; permitNumber: string };
  /** The original permit, shown above the fields. */
  children: ReactNode;
}) {
  const [draft, setDraft] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<SaveProblem | DecisionProblem | null>(null);
  const [saving, startSaving] = useTransition();
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const form = useRef<HTMLFormElement>(null);

  const current = effectiveDraft(draft, saved);
  const dirty = JSON.stringify(current) !== JSON.stringify(saved);
  useUnsavedWarning(dirty);

  // Move to the first thing that needs fixing.
  useEffect(() => {
    if (Object.keys(errors).length) {
      form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
    }
  }, [errors]);

  const field = (id: string, path: string, hasHint = false) => ({
    id,
    "aria-invalid": errors[path] ? true : undefined,
    "aria-describedby": errors[path] || hasHint ? `${id}-message` : undefined,
  });

  /*
   * Returning something to how it was saved restores the saved confirmation,
   * so undoing a change doesn't record a new check that never happened.
   */
  const confirm = (key: "addressConfirmation" | "evidenceConfirmation", on: boolean) =>
    setDraft((now) => {
      if (!on) return { ...now, [key]: "none" };
      const restored = { ...now, [key]: "keep" as const };
      const holds = saved[key] === "keep" && effectiveDraft(restored, saved)[key] === "keep";
      return holds ? restored : { ...now, [key]: "now" };
    });

  const setContact = (type: ContactType, change: Partial<ContactDraft>) =>
    setDraft((now) => ({
      ...now,
      contacts: { ...now.contacts, [type]: { ...now.contacts[type], ...change } },
    }));

  const setStatus = (type: ContactType, state: VerificationState) =>
    setDraft((now) => {
      const withState = (confirmation: ContactDraft["confirmation"]): LeadDraft => ({
        ...now,
        contacts: { ...now.contacts, [type]: { ...now.contacts[type], state, confirmation } },
      });
      const holds =
        saved.contacts[type].state === state &&
        effectiveDraft(withState("keep"), saved).contacts[type].state === state;
      return withState(holds ? "keep" : "now");
    });

  const setDetail = (key: DetailKey, change: Partial<LeadDraft["details"][DetailKey]>) =>
    setDraft((now) => ({
      ...now,
      details: { ...now.details, [key]: { ...now.details[key], ...change } },
    }));

  const save = () => {
    const parsed = leadSchema.safeParse(current);
    if (!parsed.success) {
      setProblem({ error: "Not saved. Fix the fields marked below." });
      setErrors(
        Object.fromEntries(
          parsed.error.issues.map((issue) => [issue.path.join("."), issue.message]),
        ),
      );
      return;
    }
    setErrors({});
    setProblem(null);
    // Success reloads this page with the saved draft.
    startSaving(async () => {
      const result = await saveResearch(permitId, version, current);
      if (result) setProblem(result);
    });
  };

  const qualify = () => {
    if (!leadId || !version) return;
    setProblem(null);
    startSaving(async () => {
      const result = await qualifyLead({ permitId, leadId, seen: version });
      if (result) setProblem(result);
    });
  };

  const named = current.businessName.trim() !== "";
  const canConfirmEvidence = Boolean(
    named && current.reason.trim() && current.evidenceSource && current.evidenceDetail.trim(),
  );
  // Saving a new name turns "Verified" details into estimates, so their dates go now.
  const renamed =
    saved.businessName.trim() !== "" && !sameText(saved.businessName, draft.businessName);
  const requirements = qualificationChecklist(toQualification(current, facts));
  const open = requirements.filter((r) => !r.met).length;

  return (
    <form
      ref={form}
      method="post"
      noValidate
      className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_240px]"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="@container grid min-w-0 gap-6">
        {notice && !dirty ? (
          <p role="status" className="rounded-md border bg-surface px-3 py-2">
            {notice}
          </p>
        ) : null}
        {/* Filling the name goes through the same rule as typing it. */}
        <LeadForm
          value={{
            useName: (name) => setDraft((now) => renameBusiness(now, name)),
            useContact: (type, value, sourceUrl) => setDraft((now) => fillContact(now, type, value, sourceUrl)),
            fill: (suggestion) => setDraft((now) => fillSuggestion(now, suggestion)),
          }}
        >
          {children}
        </LeadForm>
        <PermitGrouping group={group} dirty={dirty} />
        <fieldset disabled={!ready || saving} className="grid min-w-0 gap-6">
          <Section title="Business">
            <div className="grid items-start gap-4 @lg:grid-cols-2">
              <FormField id="businessName" label="Business name" error={errors.businessName}>
                <Input
                  {...field("businessName", "businessName")}
                  value={draft.businessName}
                  autoComplete="off"
                  onChange={(e) => setDraft((now) => renameBusiness(now, e.target.value))}
                />
              </FormField>
              <FormField id="businessType" label="Business type" error={errors.businessType}>
                <NativeSelect
                  {...field("businessType", "businessType")}
                  className="w-full"
                  value={draft.businessType}
                  onChange={(e) =>
                    setDraft((now) => ({
                      ...now,
                      businessType: e.target.value as LeadDraft["businessType"],
                    }))
                  }
                >
                  <NativeSelectOption value="">Choose a business type</NativeSelectOption>
                  {Object.entries(BUSINESS_TYPES).map(([value, label]) => (
                    <NativeSelectOption key={value} value={value}>
                      {label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </FormField>
            </div>
            <Confirm
              id="addressConfirmed"
              label="This business will occupy or manage the permit address"
              note={
                current.addressConfirmation === "keep" && checked?.address
                  ? `Confirmed ${day(checked.address)}`
                  : named
                    ? facts.address
                    : "Name the business first."
              }
              checked={current.addressConfirmation !== "none"}
              disabled={!named}
              error={errors.addressConfirmation}
              onChange={(on) => confirm("addressConfirmation", on)}
            />
          </Section>

          <Section title="Contact" note="One working phone or email is enough.">
            <div className="grid items-start gap-3 @lg:grid-cols-2">
              {CONTACT_TYPES.map((type) => {
                const contact = current.contacts[type];
                const labels = CONTACT_LABELS[type];
                const path = `contacts.${type}`;
                const stamped =
                  contact.confirmation === "keep" && contact.state !== "not_researched"
                    ? checked?.contacts[type]
                    : null;
                return (
                  <div key={type} className="grid gap-3 rounded-lg border p-3">
                    <div className="grid gap-3">
                      <FormField id={type} label={labels.value} error={errors[`${path}.value`]}>
                        <Input
                          {...field(type, `${path}.value`)}
                          type={type === "phone" ? "tel" : "email"}
                          value={draft.contacts[type].value}
                          autoComplete="off"
                          onChange={(e) => setDraft((now) => editContactValue(now, type, e.target.value))}
                        />
                      </FormField>
                      <FormField id={`${type}-status`} label={labels.status} error={errors[`${path}.state`]}>
                        <NativeSelect
                          {...field(`${type}-status`, `${path}.state`)}
                          className="w-full"
                          value={contact.state}
                          onChange={(e) => setStatus(type, e.target.value as VerificationState)}
                        >
                          {Object.entries(CONTACT_STATES).map(([value, label]) => (
                            <NativeSelectOption key={value} value={value}>
                              {label}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </FormField>
                    </div>
                    {stamped ? (
                      <p className="text-xs text-muted-foreground">
                        {contact.state === "verified"
                          ? `Verified ${day(stamped)} by ${type === "phone" ? "phone call" : "email reply"}`
                          : `Checked ${day(stamped)}`}
                      </p>
                    ) : contact.state === "verified" ? (
                      <p className="text-xs text-muted-foreground">{labels.verified}</p>
                    ) : null}
                    <FormField
                      id={`${type}-source`}
                      label={`Where the ${type === "phone" ? "number" : "address"} was found`}
                      error={errors[`${path}.sourceUrl`]}
                    >
                      <Input
                        {...field(`${type}-source`, `${path}.sourceUrl`)}
                        type="url"
                        inputMode="url"
                        placeholder="https:// (optional)"
                        value={contact.sourceUrl}
                        onChange={(e) => setContact(type, { sourceUrl: e.target.value })}
                      />
                    </FormField>
                  </div>
                );
              })}
            </div>
            <FormField
              id="askForTitle"
              label="Who to ask for"
              hint="A job title is enough. No name needed."
              error={errors.askForTitle}
            >
              <Input
                {...field("askForTitle", "askForTitle", true)}
                value={draft.askForTitle}
                autoComplete="off"
                onChange={(e) => setDraft((now) => ({ ...now, askForTitle: e.target.value }))}
              />
            </FormField>
          </Section>

          <Section title="Cleaning opportunity">
            <FormField
              id="reason"
              label="Why this business may need cleaning"
              hint='Say what changes for this business. "New offices need cleaning" is too vague.'
              error={errors.reason}
            >
              <Textarea
                {...field("reason", "reason", true)}
                rows={3}
                value={draft.reason}
                onChange={(e) => setDraft((now) => editEvidence(now, { reason: e.target.value }))}
              />
            </FormField>
            <div className="grid items-start gap-4 @lg:grid-cols-2">
              <FormField id="evidenceSource" label="Evidence source" error={errors.evidenceSource}>
                <NativeSelect
                  {...field("evidenceSource", "evidenceSource")}
                  className="w-full"
                  value={draft.evidenceSource}
                  onChange={(e) =>
                    setDraft((now) =>
                      editEvidence(now, {
                        evidenceSource: e.target.value as LeadDraft["evidenceSource"],
                      }),
                    )
                  }
                >
                  <NativeSelectOption value="">Choose a source</NativeSelectOption>
                  {Object.entries(EVIDENCE_SOURCES).map(([value, label]) => (
                    <NativeSelectOption key={value} value={value}>
                      {label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField id="evidenceDetail" label="What the source says" error={errors.evidenceDetail}>
                <Textarea
                  {...field("evidenceDetail", "evidenceDetail")}
                  rows={2}
                  placeholder="The permit line or call note"
                  value={draft.evidenceDetail}
                  onChange={(e) =>
                    setDraft((now) => editEvidence(now, { evidenceDetail: e.target.value }))
                  }
                />
              </FormField>
            </div>
            <Confirm
              id="evidenceConfirmed"
              label="The reason is specific to this business and the evidence supports it"
              note={
                current.evidenceConfirmation === "keep" && checked?.evidence
                  ? `Confirmed ${day(checked.evidence)}`
                  : canConfirmEvidence
                    ? undefined
                    : named
                      ? "Add the reason and its evidence first."
                      : "Name the business first."
              }
              checked={current.evidenceConfirmation !== "none"}
              disabled={!canConfirmEvidence}
              error={errors.evidenceConfirmation}
              onChange={(on) => confirm("evidenceConfirmation", on)}
            />
          </Section>

          <Section title="Optional details" note="Not needed to qualify.">
            <div className="grid items-start gap-4 @lg:grid-cols-2">
              {DETAIL_KEYS.map((key) => {
                const detail = draft.details[key];
                const unchanged =
                  detail.value.trim() === saved.details[key].value &&
                  detail.source === saved.details[key].source;
                const verifiedOn = unchanged && !renamed ? checked?.details[key] : null;
                return (
                  <div key={key} className="grid content-start gap-2">
                    <FormField id={key} label={DETAILS[key]} error={errors[`details.${key}.value`]}>
                      <Input
                        {...field(key, `details.${key}.value`)}
                        value={detail.value}
                        autoComplete="off"
                        onChange={(e) => setDetail(key, { value: e.target.value })}
                      />
                    </FormField>
                    {key === "openingWindow" ? (
                      <div>
                        <EvidenceMark evidence={{ kind: "estimate" }} />
                      </div>
                    ) : (
                      <FormField
                        id={`${key}-source`}
                        label={
                          <>
                            Source<span className="sr-only"> of {DETAILS[key].toLowerCase()}</span>
                          </>
                        }
                        error={errors[`details.${key}.source`]}
                      >
                        <NativeSelect
                          {...field(`${key}-source`, `details.${key}.source`)}
                          className="w-full"
                          value={detail.source}
                          onChange={(e) =>
                            setDetail(key, { source: e.target.value as DetailSource | "" })
                          }
                        >
                          <NativeSelectOption value="">Choose a source</NativeSelectOption>
                          {Object.entries(DETAIL_SOURCES).map(([value, label]) => (
                            <NativeSelectOption key={value} value={value}>
                              {label}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                        {verifiedOn ? (
                          <EvidenceMark evidence={{ kind: "verified", on: formatDay(verifiedOn) }} />
                        ) : null}
                      </FormField>
                    )}
                  </div>
                );
              })}
            </div>
          </Section>
        </fieldset>
      </div>

      <aside aria-labelledby="checklist" className="rounded-lg border p-4 lg:sticky lg:top-4">
        <Checklist requirements={requirements} />
        <div className="mt-4 grid gap-2">
          <Button
            type="button"
            disabled={!ready || saving || open > 0 || dirty || !leadId}
            aria-describedby="qualify-note"
            onClick={qualify}
          >
            Qualify lead
          </Button>
          <p id="qualify-note" className="text-xs text-muted-foreground">
            {open
              ? `Finish the ${open} open ${open === 1 ? "requirement" : "requirements"} to qualify this lead.`
              : dirty || !leadId
                ? "Save the draft, then qualify it."
                : "All nine are met. You make the final decision."}
          </p>
          {problem ? (
            <p role="alert" className="rounded-md border border-error/30 bg-error-surface px-3 py-2 text-destructive">
              {problem.error}
              {problem.otherPermitId ? (
                <>
                  {" "}
                  <Link
                    href={`/admin/research/${problem.otherPermitId}`}
                    className="underline underline-offset-2"
                  >
                    Open that lead
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
          <Button type="submit" variant="outline" disabled={!ready || saving}>
            {saving ? "Saving…" : "Save draft"}
          </Button>
          {dirty ? <p className="text-xs text-warning-text">Unsaved changes</p> : null}
          {delivered && leadId && version ? (
            <>
              <IncorrectButton
                where={{ permitId, leadId, seen: version }}
                business={saved.businessName}
                trigger={
                  <Button type="button" variant="outline" disabled={!ready || saving || dirty}>
                    Mark incorrect
                  </Button>
                }
              />
              <p className="text-xs text-muted-foreground">
                This lead was sent to a company, so it can&apos;t be set aside. Fix it and qualify it
                again, or mark it incorrect.
              </p>
            </>
          ) : (
            <>
            <EarlyWatchButton
              where={{ permitId, seen: version ?? permitVersion }}
              today={today}
              trigger={
                <Button type="button" variant="outline" disabled={!ready || saving || dirty}>
                  Move to Early Watch
                </Button>
              }
            />
            <NotRelevantButton
              where={{ permitId, seen: version ?? permitVersion }}
              trigger={
                <Button
                  type="button"
                  variant="link"
                  className="text-destructive"
                  disabled={!ready || saving || dirty}
                >
                  Mark not relevant
                </Button>
              }
            />
            {dirty ? (
              <p className="text-xs text-muted-foreground">
                Save or undo your changes before setting it aside.
              </p>
            ) : null}
            </>
          )}
        </div>
      </aside>
    </form>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid gap-4">
      <div>
        <h2 className="text-section font-semibold">{title}</h2>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Confirm({
  id,
  label,
  note,
  error,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  note?: string;
  error?: string;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex gap-2.5">
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={checked}
        disabled={disabled && !checked}
        aria-invalid={error ? true : undefined}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-note`}
        onCheckedChange={(state) => onChange(state === true)}
      />
      {/* One label over both lines, so the whole block ticks the box. */}
      <label htmlFor={id} className="block phone:min-h-11">
        <span id={`${id}-label`} className="block">
          {label}
        </span>
        <span
          id={`${id}-note`}
          className={cn("block text-xs", error ? "text-destructive" : "text-muted-foreground")}
        >
          {error ?? note}
        </span>
      </label>
    </div>
  );
}
