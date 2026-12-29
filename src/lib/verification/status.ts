/**
 * What has been established about a business at a permit. Each thing checked is
 * kept apart; the one status is worked out from the newest record of each.
 */
import type { MarkStyle } from "@/lib/ui/statuses";

export const DIMENSIONS = {
  business: "Business identity",
  address: "Street address",
  suite: "Suite or unit",
  occupancy: "Occupancy",
  contact: "Business contact",
  opportunity: "Cleaning opportunity",
} as const;
export type Dimension = keyof typeof DIMENSIONS;

export const OUTCOMES = {
  confirmed: "Confirmed by a person",
  supported: "Supported by a source",
  conflicting: "Conflicting information",
  unable: "Unable to verify",
  rejected: "Rejected",
} as const;
export type Outcome = keyof typeof OUTCOMES;

export const METHODS = {
  phone_conversation: "Phone conversation",
  email_reply: "Email reply",
  in_person: "In person",
  other_human: "Another human check",
  public_source: "Public website or listing",
} as const;
export type Method = keyof typeof METHODS;

/** Ways of trying that got no answer. They find nothing out, so they settle nothing. */
export const ATTEMPTS = {
  no_phone_answer: "Called: no answer or voicemail",
  no_email_reply: "Wrote: no reply or automated reply",
  visit_nobody: "Visited: nobody to ask",
} as const;
export type Attempt = keyof typeof ATTEMPTS;

/** Who answered, by role only. A list, so that no name is typed. */
export const ROLES_ANSWERING = {
  front_desk: "Front desk or reception",
  office_manager: "Office manager",
  practice_manager: "Practice manager",
  facilities: "Facilities or operations",
  owner: "Owner or principal",
  other_staff: "Other staff member",
} as const;
export type AnsweringRole = keyof typeof ROLES_ANSWERING;

export const VERIFICATION_STATUSES = {
  not_started: { label: "Not started", shape: "hollow", tone: "neutral" },
  researching: { label: "Researching", shape: "half", tone: "navy" },
  business_confirmed: { label: "Business confirmed", shape: "half", tone: "teal" },
  location_confirmed: { label: "Location confirmed", shape: "half", tone: "teal" },
  contact_confirmed: { label: "Contact confirmed", shape: "solid", tone: "teal" },
  opportunity_confirmed: { label: "Opportunity confirmed", shape: "solid", tone: "success" },
  partially_confirmed: { label: "Partially confirmed", shape: "half", tone: "warning" },
  conflicting: { label: "Conflicting information", shape: "solid", tone: "warning" },
  unable: { label: "Unable to verify", shape: "dashed", tone: "neutral" },
  rejected: { label: "Rejected", shape: "hollow", tone: "error" },
} as const satisfies Record<string, MarkStyle>;
export type VerificationStatus = keyof typeof VERIFICATION_STATUSES;

export interface Checked {
  seq: number;
  dimension: string;
  outcome: string;
  checked_address: string;
  method?: string;
}

/** A street address that names a space within a building. */
export const hasUnit = (address: string): boolean => /\b(unit|suite|ste)\b|#/i.test(address);

export type Latest<T> = Partial<Record<Dimension, T>>;

/**
 * The newest record of each dimension. One made against an address the permit
 * no longer has doesn't count, and a website or listing never replaces what a
 * person said.
 */
export function latestOf<T extends Checked>(records: T[], address: string): Latest<T> {
  const latest: Latest<T> = {};
  for (const record of records.toSorted((a, b) => a.seq - b.seq)) {
    if (record.dimension === "queued" || record.dimension === "attempt") continue;
    const dimension = record.dimension as Dimension;
    const held = latest[dimension];
    const source = record.method === "public_source" && (record.outcome === "supported" || record.outcome === "unable");
    if (record.checked_address !== address) delete latest[dimension];
    else if (!source || !held || held.method === "public_source") latest[dimension] = record;
  }
  return latest;
}

const is = <T extends Checked>(latest: Latest<T>, dimension: Dimension, outcome: Outcome) =>
  latest[dimension]?.outcome === outcome;

/** Where it is: the street address, that the business occupies it, and any suite. */
export const locationConfirmed = <T extends Checked>(latest: Latest<T>, address: string): boolean =>
  is(latest, "address", "confirmed") &&
  is(latest, "occupancy", "confirmed") &&
  (!hasUnit(address) || is(latest, "suite", "confirmed"));

export function statusOf<T extends Checked>(records: T[], address: string): VerificationStatus {
  const latest = latestOf(records, address);
  const outcomes = Object.values(latest).map((r) => r.outcome);
  if (!outcomes.length) return attempts(records) ? "researching" : "not_started";
  if (is(latest, "business", "rejected") || is(latest, "occupancy", "rejected")) return "rejected";
  if (outcomes.includes("conflicting")) return "conflicting";

  if (!outcomes.includes("confirmed")) {
    return outcomes.every((o) => o === "unable") ? "unable" : "researching";
  }
  const business = is(latest, "business", "confirmed");
  const location = locationConfirmed(latest, address);
  const contact = is(latest, "contact", "confirmed");
  if (business && location && contact) {
    return is(latest, "opportunity", "confirmed") ? "opportunity_confirmed" : "contact_confirmed";
  }
  if (business && location) return "location_confirmed";
  if (business && outcomes.filter((o) => o === "confirmed").length === 1) return "business_confirmed";
  return "partially_confirmed";
}

export const attempts = <T extends Checked>(records: T[]): number =>
  records.filter((r) => r.dimension === "attempt").length;

/** How much is actually known about one thing, keeping research apart from a person's answer. */
export const KNOWLEDGE = {
  confirmed: { label: "Confirmed by a person", shape: "solid", tone: "success" },
  research: { label: "Found in research, not confirmed", shape: "half", tone: "navy" },
  conflicting: { label: "Conflicting", shape: "solid", tone: "warning" },
  rejected: { label: "Rejected", shape: "hollow", tone: "error" },
  unknown: { label: "Unknown", shape: "dashed", tone: "neutral" },
} as const satisfies Record<string, MarkStyle>;
export type Knowledge = keyof typeof KNOWLEDGE;

/** `found` says whether research holds anything on it, when nothing is recorded. */
export function knowledgeOf(record: Checked | undefined, found: boolean): Knowledge {
  if (record?.outcome === "confirmed") return "confirmed";
  if (record?.outcome === "conflicting") return "conflicting";
  if (record?.outcome === "rejected") return "rejected";
  return record?.outcome === "supported" || found ? "research" : "unknown";
}

/** What a source supports and no person has confirmed, and where things disagree. */
export function researchOf<T extends Checked & { note?: string }>(records: T[], address: string) {
  const entries = Object.entries(latestOf(records, address)) as [Dimension, T][];
  return {
    found: entries.filter(([, r]) => r.outcome === "supported").map(([d]) => DIMENSIONS[d]),
    conflicts: entries
      .filter(([, r]) => r.outcome === "conflicting")
      .map(([d, r]) => `${DIMENSIONS[d]}: ${r.note ?? ""}`),
  };
}

/**
 * What to say about contacts. A record can note that one is published without
 * holding it, so an empty list doesn't mean nothing was found.
 */
export function contactNote(outcome: string | undefined, listed: number): string {
  if (listed) return "";
  if (outcome === "confirmed") return "A person verified one. The number or address itself isn't stored here.";
  if (outcome === "supported") {
    return "A published one was found online, not verified. It isn't stored here: open the web source.";
  }
  return "None recorded";
}

/** What no person has confirmed yet. */
export function missing<T extends Checked>(records: T[], address: string): string[] {
  const latest = latestOf(records, address);
  return (Object.keys(DIMENSIONS) as Dimension[])
    .filter((d) => d !== "suite" || hasUnit(address))
    .filter((d) => !is(latest, d, "confirmed"))
    .map((d) => DIMENSIONS[d]);
}

const ASK: Record<Dimension, string> = {
  business: "Ask whether this is the business, and the name they trade under",
  address: "Ask them to confirm the street address",
  suite: "Ask which suite or unit they occupy",
  occupancy: "Ask whether they occupy the space now, or when they will",
  contact: "Ask whether this is the right number or email for cleaning, and whose role to ask for",
  opportunity: "Ask whether they arrange their own cleaning",
};

export function nextAction<T extends Checked>(records: T[], address: string, hasContact: boolean): string {
  const status = statusOf(records, address);
  if (status === "rejected") return "Nothing more. Choose another candidate.";
  if (status === "conflicting") return "Settle the disagreement with the business. Don't pick a side from a listing.";
  const latest = latestOf(records, address);
  if (!hasContact && !is(latest, "contact", "confirmed")) return "Find a published business phone or email";
  const next = (Object.keys(DIMENSIONS) as Dimension[])
    .filter((d) => d !== "suite" || hasUnit(address))
    .find((d) => !is(latest, d, "confirmed"));
  return next ? ASK[next] : "Finish the lead in research and approve it if all nine requirements are met";
}

export const VALUE_TAGS = {
  commercial: "Likely commercial cleaning prospect",
  post_construction: "Post-construction cleanup",
  recurring_office: "Recurring office cleaning",
  medical_office: "Medical-office cleaning",
  outside_area: "Outside the service area",
  wrong_type: "Wrong business type",
  no_opportunity: "No credible cleaning opportunity",
  contact_unusable: "Contact information unusable",
  uncertain: "Opportunity uncertain",
  worth_research: "Worth further research",
  potentially_valuable: "Potentially valuable",
} as const;
export type ValueTag = keyof typeof VALUE_TAGS;

const PROSPECT: string[] = ["commercial", "post_construction", "recurring_office", "medical_office", "potentially_valuable"];
const AGAINST: string[] = ["outside_area", "wrong_type", "no_opportunity"];

/** Judged a prospect by the newest assessment, with nothing in it against. */
export const isRelevant = (tags: string[]): boolean =>
  tags.some((t) => PROSPECT.includes(t)) && !tags.some((t) => AGAINST.includes(t));

export interface Measured {
  status: VerificationStatus;
  latest: Latest<Checked>;
  address: string;
  businessName: string;
  hasContact: boolean;
  tags: string[];
  qualified: boolean;
  assignable: boolean;
}

/** The sample's results, counted. Nothing is estimated. */
export function measures(rows: Measured[]): { label: string; value: number }[] {
  const count = (test: (row: Measured) => boolean) => rows.filter(test).length;
  const confirmed = (row: Measured, d: Dimension) => row.latest[d]?.outcome === "confirmed";
  return [
    { label: "Selected", value: rows.length },
    { label: "Business name recorded", value: count((r) => r.businessName !== "") },
    { label: "Business confirmed", value: count((r) => confirmed(r, "business")) },
    { label: "Location confirmed", value: count((r) => locationConfirmed(r.latest, r.address)) },
    { label: "Suite confirmed", value: count((r) => confirmed(r, "suite")) },
    { label: "Contact found", value: count((r) => r.hasContact) },
    { label: "Contact verified by a person", value: count((r) => confirmed(r, "contact")) },
    { label: "Conflicting", value: count((r) => r.status === "conflicting") },
    { label: "Unable to verify", value: count((r) => r.status === "unable") },
    { label: "Judged relevant", value: count((r) => isRelevant(r.tags)) },
    { label: "Qualified", value: count((r) => r.qualified) },
    { label: "Assignable", value: count((r) => r.assignable) },
  ];
}
