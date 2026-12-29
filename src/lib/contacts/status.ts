/**
 * What a recorded contact is worth. A found number is not a verified one:
 * "Human verified" comes only from a lead at the same location, where the
 * existing rule applies (a real person confirmed the business and location).
 */
import { daysBetween, type Day } from "@/lib/dates";

export const CONTACT_KINDS = { phone: "Phone", email: "Email", person: "Person" } as const;
export type ContactKind = keyof typeof CONTACT_KINDS;

export const CONTACT_ROLES = {
  owner: "Owner",
  facilities: "Facilities",
  operations: "Operations",
  property: "Property management",
  vendor: "Cleaning or vendor decisions",
  other: "General or other",
} as const;
export type ContactRole = keyof typeof CONTACT_ROLES;

export const SOURCE_KINDS = {
  business_website: "Business website",
  public_registry: "Public registry",
  other_public_source: "Other public source",
  phone_call: "Phone call",
  email_reply: "Email reply",
  permit_record: "Permit record",
} as const;
export type SourceKind = keyof typeof SOURCE_KINDS;
export const LINKED_SOURCES: SourceKind[] = ["business_website", "public_registry", "other_public_source"];

/** What an admin may set by hand. "none" restores. */
export const FLAGS = {
  none: "Restore",
  needs_review: "Needs review",
  outdated: "Out of date",
  rejected: "Wrong or unrelated",
  do_not_contact: "Asked not to be contacted",
} as const;
export type Flag = keyof typeof FLAGS;

export type ContactStatus =
  | "discovered"
  | "supported"
  | "needs_review"
  | "verified"
  | "outdated"
  | "rejected"
  | "do_not_contact";

/** A contact nobody has seen for longer than this needs looking at again. */
export const STALE_DAYS = 180;
/** When to search again after finding nothing. */
export const RECHECK_DAYS = 90;

const FREE_MAIL = new Set([
  "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "aol.com", "icloud.com", "comcast.net",
  "verizon.net", "live.com", "msn.com", "protonmail.com", "proton.me",
]);
export const isFreeMail = (email: string) => FREE_MAIL.has(email.trim().toLowerCase().split("@").at(-1) ?? "");

/** Two writings of one value compare equal. Mirrors the database's contact_key. */
export function contactKey(kind: ContactKind, value: string): string {
  const plain = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (kind !== "phone") return plain;
  const [, number, extension = ""] = /^(.*?)(?:\s*,?\s*(?:ext\.?|extension|x)\s*(\d{1,6}))?$/.exec(plain)!;
  const digits = number.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return extension ? `${digits}x${extension}` : digits;
}

export interface Source {
  kind: string;
  names_location: boolean;
  states_title: boolean;
  observed_on: Day;
  /** The address of the permit this was checked against, as it was then and as it is now. */
  checked_address: string;
  current_address: string;
}

export interface StatusInput {
  kind: ContactKind;
  flag: Flag;
  sources: Source[];
  /** The business has confirmed places at more than one location. */
  severalLocations: boolean;
  /** What leads at this location say about the same value. */
  onLead: "verified" | "failed" | null;
  today: Day;
}

function isSupported({ kind, sources, severalLocations }: StatusInput) {
  // A person's name is supported only where a source also gives their role.
  const usable = sources.filter(
    (s) => s.kind !== "permit_record" && (kind !== "person" || s.states_title),
  );
  const credible = usable.some(
    (s) =>
      (s.kind === "business_website" || s.kind === "public_registry") &&
      (!severalLocations || s.names_location),
  );
  return credible || new Set(usable.map((s) => s.kind)).size >= 2;
}

/** In order of precedence: a rejection, a doubt, a verification, support, discovery. */
export function contactStatus(input: StatusInput): { status: ContactStatus; why: string } {
  const { flag, sources, onLead, today, kind } = input;
  if (flag === "do_not_contact" || flag === "rejected" || flag === "outdated") {
    return { status: flag, why: "" };
  }
  if (flag === "needs_review") return { status: "needs_review", why: "Marked by an admin." };
  if (onLead === "failed") return { status: "needs_review", why: "It didn't work on a lead here." };
  const latest = sources.toSorted((a, b) => b.observed_on.localeCompare(a.observed_on))[0];
  if (latest && latest.checked_address !== latest.current_address) {
    return { status: "needs_review", why: "The permit's address was corrected since this was checked." };
  }
  if (latest && daysBetween(latest.observed_on, today) > STALE_DAYS) {
    return { status: "needs_review", why: `Not seen for over ${STALE_DAYS} days.` };
  }
  // A person is never verified: a call to a number says nothing about who holds a job.
  if (onLead === "verified" && kind !== "person") return { status: "verified", why: "Verified on a lead here." };
  return { status: isSupported(input) ? "supported" : "discovered", why: "" };
}

export interface QueueBusiness {
  confirmedAt: string;
  research: { status: string; last_searched_on: Day | null; recheck_on: Day | null } | null;
  /** Something is still recorded that hasn't been erased, rejected or found out of date. */
  hasContacts: boolean;
}

/** Never searched first, oldest confirmation first; then those due again, longest waiting first. */
export function queueOrder<T extends QueueBusiness>(businesses: T[], today: Day): T[] {
  const fresh = (b: T) => !b.research?.last_searched_on;
  const due = ({ research, hasContacts }: T) => {
    if (!research?.last_searched_on) return true;
    if (research.status === "to_research") return true;
    // What was found has since been erased or set aside.
    if (research.status === "found" && !hasContacts) return true;
    if (research.recheck_on) return research.recheck_on <= today;
    return daysBetween(research.last_searched_on, today) > STALE_DAYS;
  };
  const since = (b: T) => (fresh(b) ? b.confirmedAt : (b.research!.recheck_on ?? b.research!.last_searched_on!));
  return businesses
    .filter(due)
    .toSorted((a, b) => Number(fresh(b)) - Number(fresh(a)) || since(a).localeCompare(since(b)));
}
