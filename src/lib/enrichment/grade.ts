/**
 * Fixed rules that turn listings at a permit's address into a graded result.
 * Nothing here confirms a business or verifies a contact.
 */
import { nameKey, SHARED_HOSTS } from "@/lib/identity/duplicates";
import { namesInDescription } from "@/lib/identity/suggest";
import { compareAddresses, parseAddress, suiteInText, type Address, type UnitMatch } from "./address";
import { servedOf, type Served } from "./category";
import { COUNTY_LISTS, NEW_ACCOUNT } from "./county-accounts";
import { distinctive, namedInText, sharesName } from "./names";

export const RULES_VERSION = "m30.1";
const STALE_AFTER_MONTHS = 12;
const MAX_MATCHES = 12;

export const GRADES = {
  A: "Corroborated",
  B: "Location only",
  C: "Conflicting",
  D: "Unknown",
} as const;
export type Grade = keyof typeof GRADES;

export const PROVIDERS = {
  overture: "Overture Maps places",
  nppes: "NPPES registry",
  loudoun: "Loudoun County business accounts",
  website: "Business’s own website",
} as const;
export type Provider = keyof typeof PROVIDERS;

export interface Listing {
  provider: Provider;
  /** Who the record comes from. Two records with one origin are one source. */
  origin: string;
  license: string;
  recordId: string;
  release: string;
  retrievedOn: string;
  name: string;
  street: string;
  city: string;
  zip: string;
  category: string;
  served: Served;
  phone: string;
  website: string;
  email: string;
  updatedOn: string | null;
}

export interface Source {
  provider: Provider;
  origin: string;
  license: string;
  recordId: string;
  release: string;
  retrievedOn: string;
  updatedOn: string | null;
  url: string;
  listedName: string;
  listedAddress: string;
  category: string;
  /** What this source states. */
  facts: string[];
}

export interface Match {
  name: string;
  unitMatch: UnitMatch;
  namedByPermit: boolean;
  served: Served;
  stale: boolean;
  phones: string[];
  websites: string[];
  emails: string[];
  /** The county holds a business account for it at the permit's own suite (or address, if there is no suite). */
  countyAccount?: boolean;
  /** ...one that the newest quarterly list of new accounts also has. */
  newAccount?: boolean;
  sources: Source[];
}

export interface ResearchPermit {
  address: string;
  city: string;
  zip: string;
  applicant: string;
  description: string;
}

export interface Result {
  grade: Grade;
  served: Served;
  businessName: string;
  reasons: string[];
  matches: Match[];
}

export const sourceUrl = (listing: Pick<Listing, "provider" | "recordId"> & { website?: string }) => {
  if (listing.provider === "website") return listing.website ?? "";
  if (listing.provider === "loudoun") return COUNTY_LISTS.active.url;
  return listing.provider === "nppes"
    ? `https://npiregistry.cms.hhs.gov/provider-view/${encodeURIComponent(listing.recordId.split("-")[0])}`
    : "https://docs.overturemaps.org/guides/places";
};

const digits = (phone: string) => phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const host = (website: string) => {
  try {
    const name = new URL(website).hostname.toLowerCase().replace(/^www\./, "");
    return SHARED_HOSTS.has(name) ? "" : name;
  } catch {
    return "";
  }
};
const unique = (values: string[], key: (value: string) => string = (v) => v.toLowerCase()) => [
  ...new Map(values.filter(Boolean).map((v) => [key(v), v])).values(),
];

interface Placed {
  listing: Listing;
  address: Address;
  unitMatch: UnitMatch;
}

/** The same name, or the same phone or website with a distinctive word shared. Never a similar name alone. */
function same(a: Placed, b: Placed): boolean {
  if (a.address.unit && b.address.unit && a.address.unit !== b.address.unit) return false;
  if (nameKey(a.listing.name) === nameKey(b.listing.name)) return true;
  // The county's trade and legal names for one account.
  if (a.listing.provider === "loudoun" && b.listing.provider === "loudoun" && accountOf(a.listing) === accountOf(b.listing)) return true;
  const phone = digits(a.listing.phone);
  const site = host(a.listing.website);
  const linked = (phone && phone === digits(b.listing.phone)) || (site && site === host(b.listing.website));
  return Boolean(linked) && sharesName(a.listing.name, b.listing.name);
}

const accountOf = (listing: Listing) => listing.recordId.replace(/-legal$/, "");

const RANK: UnitMatch[] = ["suite", "building", "other_suite"];

function toMatch(group: Placed[], text: string, today: string): Match {
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - STALE_AFTER_MONTHS);
  const listings = group.map((p) => p.listing);
  return {
    // The county's list gives legal names in capitals. A directory's name reads better when there is one.
    name: (listings.find((l) => l.provider !== "loudoun") ?? listings[0]).name,
    unitMatch: RANK.find((match) => group.some((p) => p.unitMatch === match))!,
    namedByPermit: listings.some((l) => namedInText(l.name, text)),
    served: listings.some((l) => PUBLIC_BODY.test(l.name)) ? "not_served" : servedOf(listings.map((l) => l.served)),
    stale: listings.every((l) => l.updatedOn !== null && l.updatedOn < cutoff.toISOString().slice(0, 10)),
    phones: unique(listings.map((l) => l.phone), digits),
    websites: unique(listings.map((l) => l.website), (w) => host(w) || w),
    emails: unique(listings.map((l) => l.email)),
    countyAccount: group.some((p) => p.listing.provider === "loudoun" && p.unitMatch === "suite"),
    newAccount: listings.some((l) => l.provider === "loudoun" && l.category === NEW_ACCOUNT),
    sources: listings.map((l) => ({
      provider: l.provider,
      origin: l.origin,
      license: l.license,
      recordId: l.recordId,
      release: l.release,
      retrievedOn: l.retrievedOn,
      updatedOn: l.updatedOn,
      url: sourceUrl(l),
      listedName: l.name,
      listedAddress: `${l.street}, ${l.city} ${l.zip}`.trim(),
      category: l.category,
      facts: ["name", "address", ...(parseAddress(l.street)?.unit ? ["suite"] : []),
        ...(l.phone ? ["phone"] : []), ...(l.website ? ["website"] : []), ...(l.email ? ["email"] : []),
        ...(l.category ? ["category"] : [])],
    })),
  };
}

/** Listings in the permit's building, grouped into businesses. */
export function matchListings(permit: ResearchPermit, listings: Listing[], today: string): Match[] {
  const parsed = parseAddress(permit.address, permit.city, permit.zip);
  if (!parsed) return [];
  const address = { ...parsed, unit: parsed.unit || suiteInText(permit.description) };
  const groups: Placed[][] = [];
  const placed = listings
    .flatMap((listing) => {
      const at = parseAddress(listing.street, listing.city, listing.zip);
      const unitMatch = at && compareAddresses(address, at);
      return at && unitMatch ? [{ listing, address: at, unitMatch }] : [];
    })
    .toSorted((a, b) => a.listing.provider.localeCompare(b.listing.provider) || a.listing.recordId.localeCompare(b.listing.recordId));
  for (const item of placed) {
    const group = groups.find((g) => g.every((other) => !(other.address.unit && item.address.unit && other.address.unit !== item.address.unit)) && g.some((other) => same(other, item)));
    if (group) group.push(item);
    else groups.push([item]);
  }
  // The words of the address itself are not a business being named.
  const street = address.street.split(" ");
  const text = `${permit.description} ${permit.applicant}`.replace(
    new RegExp(`\\b${address.number}\\s+(?:\\w+\\s+){0,2}${street.at(-1)}\\b`, "gi"),
    " ",
  );
  return groups
    .map((group) => toMatch(group, text, today))
    .toSorted(
      (a, b) =>
        Number(b.namedByPermit) - Number(a.namedByPermit) ||
        RANK.indexOf(a.unitMatch) - RANK.indexOf(b.unitMatch) ||
        a.name.localeCompare(b.name),
    );
}

/** Government and schools are not customers' prospects, whatever category a listing gives them. */
const PUBLIC_BODY = /\b(county (of|public|parks|government|sheriff|department)|loudoun county|public schools?|town of|department of)\b/i;
/** A company named with its legal ending in any capitals, or trading as another name. */
const LEGAL_NAME = /((?:[A-Z][\w&'’.-]*,?\s+){1,5})(?:[Ll][Ll][Cc]|[Pp][Ll][Ll][Cc]|[Ii][Nn][Cc]\.?)(?![\w])/g;

/** Businesses the permit itself seems to name, the applicant included only when it states a trading name. */
function namedBusinesses(permit: ResearchPermit): string[] {
  return [
    ...namesInDescription(permit.description),
    ...[...permit.description.matchAll(LEGAL_NAME)].map((m) => m[1].trim()),
    ...(/\bdba\b/i.test(permit.applicant) ? [permit.applicant.split(",")[0]] : []),
  ];
}

const result = (grade: Grade, chosen: Match | undefined, matches: Match[], reasons: string[]): Result => ({
  grade,
  served: chosen?.served ?? "unknown",
  businessName: chosen?.name ?? "",
  reasons,
  // Those the grade turns on come first, so the cap never drops them.
  matches: matches.slice(0, MAX_MATCHES),
});

export function gradePermit(permit: ResearchPermit, listings: Listing[], today: string): Result {
  const address = parseAddress(permit.address, permit.city, permit.zip);
  if (!address) return result("D", undefined, [], ["The address has no house number to match."]);
  const hasUnit = Boolean(address.unit || suiteInText(permit.description));
  const matches = matchListings(permit, listings, today);
  if (!matches.length) return result("D", undefined, [], ["No public listing at this address."]);

  const named = matches.filter((m) => m.namedByPermit);
  const here = named.filter((m) => m.unitMatch === (hasUnit ? "suite" : "building"));
  const stale = (m: Match) => (m.stale ? ["The listing has not been updated for over a year."] : []);

  if (here.length > 1) return result("C", undefined, matches, ["The permit's words fit more than one listed business."]);
  if (here.length === 1) {
    const [chosen] = here;
    if (chosen.phones.length > 1) return result("C", chosen, matches, ["Sources give different phone numbers."]);
    return result("A", chosen, matches, [
      hasUnit ? "The permit names it, and it is listed at the same suite." : "The permit names it, and it is listed at this address.",
      ...stale(chosen),
    ]);
  }
  const elsewhere = named.find((m) => m.unitMatch === "other_suite");
  if (elsewhere) return result("C", elsewhere, matches, ["The permit names it, but it is listed at a different suite."]);
  const unstated = named.find((m) => m.unitMatch === "building");
  if (unstated) {
    return result("B", unstated, matches, ["The permit names it, but the listing gives no suite.", ...stale(unstated)]);
  }

  const atSuite = matches.filter((m) => m.unitMatch === "suite");
  // Old listings linger after a business moves out. The county's account says who is there now.
  const accounts = atSuite.filter((m) => m.countyAccount);
  if (atSuite.length > 1 && accounts.length === 1) {
    const [chosen] = accounts;
    const other = namedBusinesses(permit).find((name) => distinctive(name).length > 0 && !sharesName(name, chosen.name));
    if (other) return result("C", chosen, matches, ["The permit appears to name a different business."]);
    return result("B", chosen, [chosen, ...matches.filter((m) => m !== chosen)], [
      `${atSuite.length} businesses are listed at this suite; only this one has a county business account.`,
      "The permit does not name it. It may be the previous tenant.",
    ]);
  }
  if (atSuite.length > 1) return result("C", undefined, matches, [`${atSuite.length} different businesses are listed at this suite.`]);
  if (atSuite.length === 1) {
    const [chosen] = atSuite;
    const other = namedBusinesses(permit).find(
      (name) => distinctive(name).length > 0 && !sharesName(name, chosen.name),
    );
    if (other) return result("C", chosen, matches, ["The permit appears to name a different business."]);
    return result("B", chosen, matches, [
      "Listed at this suite, but the permit does not name it. It may be the previous tenant.",
      ...(chosen.countyAccount ? ["The county holds a business account for it here."] : []),
      ...stale(chosen),
    ]);
  }
  return result("D", undefined, matches, [
    hasUnit ? "Listings are in the building, none at this suite." : "Listings are at this address, but the permit names none of them.",
  ]);
}
