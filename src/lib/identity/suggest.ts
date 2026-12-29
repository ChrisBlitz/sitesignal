/**
 * Possible names for the business at a permit's address. These are prompts for a
 * person to check, never identifications: nothing here is saved or verified.
 */
import { nameKey } from "./duplicates";

const LEGAL_SUFFIX = /(?:[A-Z0-9][\w&'’.-]*,?\s+){1,7}(?:LLC|PLLC|L\.L\.C\.|Inc\.?|P\.C\.)(?![\w])/g;
const TRADE_NAME = /\b[Dd]\/?[Bb]\/?[Aa]\s+((?:[A-Z][\w&'’-]*\s*){1,6})/g;
const NAMED_FOR = /\bfor\s+((?:[A-Z][\w&'’-]*\s+){1,4}[A-Z][\w&'’-]*)/g;
const LEADING = /^(?:(?:The|New|Proposed|Existing|Occupancy|Interior|Tenant|For|A|An|Of)\s+)+/;
const GENERIC = /\b(tenant|suite|unit|use|change|building|future|existing|occupancy|alteration|renovation|fit|shell|office space|permit)\b/i;

export function namesInDescription(description: string): string[] {
  const text = description.replace(/\s+/g, " ");
  const found = [
    ...[...text.matchAll(LEGAL_SUFFIX)].map((m) => m[0]),
    ...[...text.matchAll(TRADE_NAME)].map((m) => m[1]),
    ...[...text.matchAll(NAMED_FOR)].map((m) => m[1]),
  ]
    .map((name) => name.trim().replace(LEADING, "").replace(/[,.]+$/, "").trim())
    // All capitals is how some descriptions are written, not a name.
    .filter((name) => name.includes(" ") && /[a-z]/.test(name) && !GENERIC.test(name));
  // One name can match two patterns, with and without its legal ending.
  return [...new Map(found.toReversed().map((name) => [nameKey(name), name])).values()].toReversed().slice(0, 4);
}

const FIRM = /\b(architect\w*|architecture|design\w*|studios?|construction|contract\w*|restoration|builders?|x-?pediters?|expedit\w*|permit\w*|engineer\w*|development|consult\w*)\b/i;
/** One applicant filing at this many addresses is filing for others. */
export const REPEAT_APPLICANT = 3;

/** What the permit's applicant company probably is. Never "the occupant". */
export function applicantHint(company: string, addresses: number) {
  if (FIRM.test(company)) {
    return { role: "applicant_contractor" as const, why: "Its name suggests a contractor, designer or expediter, so probably not the occupant." };
  }
  if (addresses >= REPEAT_APPLICANT) {
    return { role: "applicant_contractor" as const, why: `It filed permits at ${addresses} addresses, so probably not the occupant.` };
  }
  return { role: "unknown" as const, why: "It filed the permit. It may or may not be the occupant." };
}
