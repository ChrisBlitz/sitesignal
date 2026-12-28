import { z } from "zod";

export type ContactType = "phone" | "email";

/** A website listing is recorded as a method but never counts as verification. */
export type VerificationMethod = "phone_call" | "email_reply" | "website_listing";

export type VerificationState = "not_researched" | "unavailable" | "verified" | "failed";

export interface Contact {
  type: ContactType;
  value: string;
  state: VerificationState;
  method: VerificationMethod | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
}

/** A phone number is confirmed by calling it, an email address by getting a reply. */
const CONFIRMS: Record<ContactType, VerificationMethod> = {
  phone: "phone_call",
  email: "email_reply",
};

/** "ext. 4", "x4" or "extension 4" after the number. */
const EXTENSION = /\s*,?\s*(?:ext\.?|extension|x)\s*\d{1,6}$/i;

export function isValidContactValue(type: ContactType, value: string): boolean {
  const trimmed = value.trim();
  if (type === "email") return z.email().safeParse(trimmed).success;
  const number = trimmed.replace(EXTENSION, "");
  const digits = number.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return /^[\d\s().+-]+$/.test(number) && digits.length === 10;
}

export function isWorkingContact(contact: Contact): boolean {
  return (
    contact.state === "verified" &&
    contact.method === CONFIRMS[contact.type] &&
    Boolean(contact.verifiedAt && contact.verifiedBy) &&
    isValidContactValue(contact.type, contact.value)
  );
}

/** Changing a value throws away what was known about the old one. */
export function withContactValue(contact: Contact, value: string): Contact {
  if (value.trim() === contact.value.trim()) return { ...contact, value };
  return { ...unverified(contact), value };
}

/** Forgets what was established about a contact, keeping the value. */
export function unverified(contact: Contact): Contact {
  return {
    ...contact,
    state: "not_researched",
    method: null,
    verifiedAt: null,
    verifiedBy: null,
  };
}
