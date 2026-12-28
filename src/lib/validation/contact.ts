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

export function isValidContactValue(type: ContactType, value: string): boolean {
  const trimmed = value.trim();
  if (type === "email") return z.email().safeParse(trimmed).success;
  const digits = trimmed.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return /^[\d\s().+-]+$/.test(trimmed) && digits.length === 10;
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
  return {
    ...contact,
    value,
    state: "not_researched",
    method: null,
    verifiedAt: null,
    verifiedBy: null,
  };
}
