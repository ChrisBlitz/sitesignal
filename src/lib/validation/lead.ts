import { z } from "zod";
import { isDay } from "@/lib/dates";
import { BUSINESS_TYPES, type BusinessType, type ProjectType } from "@/lib/domain";
import { emptyOrVisible, INVISIBLE_MESSAGE, isBlank } from "./text";
import { isValidContactValue, type Contact, type ContactType, type VerificationState } from "./contact";
import type { QualificationInput } from "./qualification";

export const EVIDENCE_SOURCES = {
  permit_record: "Permit record",
  phone_call: "Phone call",
  email_reply: "Email reply",
  business_website: "Business website",
  other_public_source: "Other public source",
} as const;

export const CONTACT_STATES = {
  not_researched: "Not checked",
  verified: "Verified",
  failed: "Didn't work",
  unavailable: "None found",
} as const satisfies Record<VerificationState, string>;

export const DETAILS = {
  decisionMaker: "Named decision-maker",
  directContact: "Direct phone or email",
  squareFootage: "Square footage",
  openingWindow: "Estimated opening window",
  builderOrManager: "Builder or property manager",
  projectCost: "Project cost",
} as const;

export const DETAIL_SOURCES = {
  verified: "Verified",
  permit: "Permit record",
  estimate: "Estimate",
} as const;

export type EvidenceSource = keyof typeof EVIDENCE_SOURCES;
export type DetailKey = keyof typeof DETAILS;
export type DetailSource = keyof typeof DETAIL_SOURCES;

export const DETAIL_KEYS = Object.keys(DETAILS) as DetailKey[];
export const CONTACT_TYPES: ContactType[] = ["phone", "email"];

/**
 * "now" was confirmed in this form and is stamped on save; "keep" is the saved
 * confirmation; "none" is not confirmed.
 */
export type Confirmation = "now" | "keep" | "none";

export interface ContactDraft {
  value: string;
  state: VerificationState;
  sourceUrl: string;
  confirmation: "now" | "keep";
}

export interface LeadDraft {
  businessName: string;
  businessType: BusinessType | "";
  addressConfirmation: Confirmation;
  askForTitle: string;
  reason: string;
  evidenceSource: EvidenceSource | "";
  evidenceDetail: string;
  evidenceConfirmation: Confirmation;
  contacts: Record<ContactType, ContactDraft>;
  details: Record<DetailKey, { value: string; source: DetailSource | "" }>;
}

const blankContact: ContactDraft = {
  value: "",
  state: "not_researched",
  sourceUrl: "",
  confirmation: "keep",
};

export const BLANK_DRAFT: LeadDraft = {
  businessName: "",
  businessType: "",
  addressConfirmation: "none",
  askForTitle: "",
  reason: "",
  evidenceSource: "",
  evidenceDetail: "",
  evidenceConfirmation: "none",
  contacts: { phone: blankContact, email: blankContact },
  details: Object.fromEntries(
    DETAIL_KEYS.map((key) => [key, { value: "", source: key === "openingWindow" ? "estimate" : "" }]),
  ) as LeadDraft["details"],
};

/** The same comparison the database makes: capitals and spacing don't matter. */
export const sameText = (a: string, b: string) => {
  const key = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
  return key(a) === key(b);
};

const uncheckedContact = (contact: ContactDraft): ContactDraft => ({
  ...contact,
  state: "not_researched",
  confirmation: "keep",
});

/*
 * Editing a fact drops a confirmation made in this form. A saved one is left
 * alone here, so undoing a typo brings it back; effectiveDraft hides it while
 * the fact differs from what was confirmed.
 */
const dropFresh = (confirmation: Confirmation): Confirmation =>
  confirmation === "now" ? "none" : confirmation;
const dropFreshContact = (contact: ContactDraft): ContactDraft =>
  contact.confirmation === "now" ? uncheckedContact(contact) : contact;

export function renameBusiness(draft: LeadDraft, businessName: string): LeadDraft {
  if (sameText(draft.businessName, businessName)) return { ...draft, businessName };
  return {
    ...draft,
    businessName,
    addressConfirmation: dropFresh(draft.addressConfirmation),
    evidenceConfirmation: dropFresh(draft.evidenceConfirmation),
    contacts: {
      phone: dropFreshContact(draft.contacts.phone),
      email: dropFreshContact(draft.contacts.email),
    },
  };
}

export function editEvidence(
  draft: LeadDraft,
  change: Partial<Pick<LeadDraft, "reason" | "evidenceSource" | "evidenceDetail">>,
): LeadDraft {
  return { ...draft, ...change, evidenceConfirmation: dropFresh(draft.evidenceConfirmation) };
}

export function editContactValue(draft: LeadDraft, type: ContactType, value: string): LeadDraft {
  const contact = draft.contacts[type];
  const next = sameText(contact.value, value) ? contact : dropFreshContact(contact);
  return { ...draft, contacts: { ...draft.contacts, [type]: { ...next, value } } };
}

/** Puts a researched value and where it was found into the form. It stays unchecked until verified. */
export function fillContact(draft: LeadDraft, type: ContactType, value: string, sourceUrl: string): LeadDraft {
  const next = editContactValue(draft, type, value);
  return { ...next, contacts: { ...next.contacts, [type]: { ...next.contacts[type], sourceUrl } } };
}

/**
 * Fills only what is still empty from research. Nothing is confirmed and no
 * contact is verified: those stay the admin's to do.
 */
export function fillSuggestion(
  draft: LeadDraft,
  s: {
    businessName: string; businessType: BusinessType | ""; askForTitle: string; reason: string;
    evidenceDetail: string; phone: string; phoneSource: string; email: string; emailSource: string;
  },
): LeadDraft {
  let next = draft.businessName.trim() ? draft : renameBusiness(draft, s.businessName);
  // A different business typed by hand: research is about another one, so nothing is filled.
  if (!sameText(next.businessName, s.businessName)) return draft;
  next = { ...next, businessType: next.businessType || s.businessType, askForTitle: next.askForTitle || s.askForTitle };
  if (!next.reason.trim() && !next.evidenceDetail.trim() && !next.evidenceSource) {
    next = editEvidence(next, { reason: s.reason, evidenceSource: "other_public_source", evidenceDetail: s.evidenceDetail });
  }
  for (const [type, value, source] of [["phone", s.phone, s.phoneSource], ["email", s.email, s.emailSource]] as const) {
    if (value && !next.contacts[type].value.trim()) next = fillContact(next, type, value, source);
  }
  return next;
}

/**
 * The draft as it will be saved: a saved confirmation does not apply once what
 * it was about has changed. `saved` is what the database holds.
 */
export function effectiveDraft(draft: LeadDraft, saved: LeadDraft): LeadDraft {
  const renamed =
    saved.businessName.trim() !== "" && !sameText(saved.businessName, draft.businessName);
  const evidenceEdited =
    draft.reason.trim() !== saved.reason.trim() ||
    draft.evidenceSource !== saved.evidenceSource ||
    draft.evidenceDetail.trim() !== saved.evidenceDetail.trim();
  const unless = (stale: boolean, confirmation: Confirmation): Confirmation =>
    stale && confirmation === "keep" ? "none" : confirmation;
  const contact = (type: ContactType): ContactDraft => {
    const now = draft.contacts[type];
    const stale = renamed || now.value.trim() !== saved.contacts[type].value.trim();
    return stale && now.confirmation === "keep" ? uncheckedContact(now) : now;
  };
  return {
    ...draft,
    addressConfirmation: unless(renamed, draft.addressConfirmation),
    evidenceConfirmation: unless(renamed || evidenceEdited, draft.evidenceConfirmation),
    contacts: { phone: contact("phone"), email: contact("email") },
  };
}

/** What the nine-point checklist needs, from a draft and its main permit. */
export function toQualification(
  draft: LeadDraft,
  permit: { address: string; projectType: ProjectType; issueDate: string; permitNumber: string },
): QualificationInput {
  const contact = (type: ContactType): Contact => {
    const { value, state } = draft.contacts[type];
    const verified = state === "verified";
    return {
      type,
      value,
      state,
      method: verified ? (type === "phone" ? "phone_call" : "email_reply") : null,
      // The database supplies the real values; here only their presence matters.
      verifiedAt: verified ? "on save" : null,
      verifiedBy: verified ? "on save" : null,
    };
  };
  return {
    businessName: draft.businessName,
    businessType: draft.businessType || null,
    address: permit.address,
    addressConfirmed: draft.addressConfirmation !== "none",
    projectType: permit.projectType,
    permitIssueDate: permit.issueDate,
    permitNumber: permit.permitNumber,
    opportunity: {
      reason: draft.reason,
      evidenceSource: draft.evidenceSource,
      evidenceDetail: draft.evidenceDetail,
      confirmed: draft.evidenceConfirmation !== "none",
    },
    contacts: CONTACT_TYPES.map(contact),
    askForTitle: draft.askForTitle,
  };
}

// ------------------------------------------------------------------ Validation

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .refine(emptyOrVisible, INVISIBLE_MESSAGE);
const line = (max: number) =>
  z
    .string()
    .transform((value) => value.trim().replace(/\s+/g, " "))
    .pipe(
      z
        .string()
        .max(max, `Use ${max} characters or fewer.`)
        .refine(emptyOrVisible, INVISIBLE_MESSAGE),
    );

const sourceUrl = z
  .string()
  .trim()
  .max(2000, "That link is too long.")
  .refine(
    (value) =>
      value === "" ||
      z.url({ protocol: /^https?$/, hostname: z.regexes.domain }).safeParse(value).success,
    "Enter a web address that starts with https://",
  );

const confirmation = z.enum(["now", "keep", "none"]);

const contactSchema = z.object({
  value: text(254),
  state: z.enum(Object.keys(CONTACT_STATES) as [VerificationState, ...VerificationState[]]),
  sourceUrl,
  confirmation: z.enum(["now", "keep"]),
});

const detailSchema = z.object({
  value: line(200),
  source: z.enum(["", "verified", "permit", "estimate"]),
});

/**
 * A draft may be incomplete; nothing here is required. These rules only refuse
 * entries that could not be true. The database repeats them.
 */
export const leadSchema = z
  .object({
    businessName: line(200),
    businessType: z.enum([
      "",
      ...(Object.keys(BUSINESS_TYPES) as [BusinessType, ...BusinessType[]]),
    ]),
    addressConfirmation: confirmation,
    askForTitle: line(200),
    reason: text(2000),
    evidenceSource: z.enum([
      "",
      ...(Object.keys(EVIDENCE_SOURCES) as [EvidenceSource, ...EvidenceSource[]]),
    ]),
    evidenceDetail: text(2000),
    evidenceConfirmation: confirmation,
    contacts: z.object({ phone: contactSchema, email: contactSchema }),
    details: z.object(
      Object.fromEntries(DETAIL_KEYS.map((key) => [key, detailSchema])) as Record<
        DetailKey,
        typeof detailSchema
      >,
    ),
  })
  .superRefine((draft, context) => {
    const issue = (path: string[], message: string) =>
      context.addIssue({ code: "custom", path, message });

    if (draft.addressConfirmation !== "none" && !draft.businessName) {
      issue(["addressConfirmation"], "Name the business before confirming its address.");
    }
    if (draft.evidenceConfirmation !== "none" && !draft.businessName) {
      issue(["evidenceConfirmation"], "Name the business before confirming the evidence.");
    } else if (
      draft.evidenceConfirmation !== "none" &&
      !(draft.reason && draft.evidenceSource && draft.evidenceDetail)
    ) {
      issue(["evidenceConfirmation"], "Add the reason and its evidence before confirming them.");
    }

    for (const type of CONTACT_TYPES) {
      const { value, state } = draft.contacts[type];
      const path = ["contacts", type, "value"];
      const what = type === "phone" ? "a 10-digit phone number" : "an email address";
      if (value && !isValidContactValue(type, value)) issue(path, `Enter ${what}.`);
      else if (!value && (state === "verified" || state === "failed")) {
        issue(path, `Enter ${what}, or change its status.`);
      }
      if (state === "verified" && !draft.businessName) {
        issue(["contacts", type, "state"], "Name the business before verifying a contact.");
      }
    }

    for (const key of DETAIL_KEYS) {
      const { value, source } = draft.details[key];
      if (value && !source && key !== "openingWindow") {
        issue(["details", key, "source"], "Say where this came from.");
      }
    }
  });

// ------------------------------------------------------------------ Decisions

const why = (missing: string) =>
  z
    .string()
    .trim()
    .max(500, "Use 500 characters or fewer.")
    .refine((value) => !isBlank(value), missing);

export const reasonSchema = z.object({ reason: why("Give a reason.") });

/** `today` is the New York date; a date to check again can't already have passed. */
export const earlyWatchSchema = (today: string) =>
  z.object({
    waitingReason: why("Say what you're waiting for."),
    estimatedOpening: line(200),
    recheckOn: z
      .string()
      .refine(isDay, "Choose a date to check again.")
      .refine((day) => day >= today, "Choose today or a later date."),
  });
