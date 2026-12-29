/**
 * Street addresses from the county and from public listings, compared
 * conservatively: the same house number and street in the same ZIP code (or
 * city), and never a match across two different street types or directions.
 */
export interface Address {
  number: string;
  street: string;
  type: string;
  direction: string;
  unit: string;
  city: string;
  zip: string;
}

/** "suite": the same stated suite. "building": the address, with no suite to compare. */
export type UnitMatch = "suite" | "building" | "other_suite";

const TYPES: Record<string, string> = {
  street: "st", st: "st", drive: "dr", dr: "dr", road: "rd", rd: "rd", place: "pl", pl: "pl",
  plaza: "plz", plz: "plz", boulevard: "blvd", blvd: "blvd", court: "ct", ct: "ct", circle: "cir",
  cir: "cir", terrace: "ter", ter: "ter", way: "way", square: "sq", sq: "sq", parkway: "pkwy",
  pkwy: "pkwy", pky: "pkwy", highway: "hwy", hwy: "hwy", lane: "ln", ln: "ln", avenue: "ave",
  ave: "ave", pike: "pike",
};
const DIRECTIONS: Record<string, string> = {
  north: "n", n: "n", south: "s", s: "s", east: "e", e: "e", west: "w", w: "w",
  northeast: "ne", ne: "ne", northwest: "nw", nw: "nw", southeast: "se", se: "se",
  southwest: "sw", sw: "sw",
};
const UNIT = /(?:\b(?:unit|suite|ste)\b\.?\s*:?\s*#?|#)\s*([a-z]?-?\d+[a-z]?(?![a-z0-9])|[a-z](?![a-z0-9]))/gi;

const unitKey = (unit: string) => unit.toLowerCase().replace(/-/g, "").replace(/^0+(?=\d)/, "");

/** The suite a permit's description states, when it states exactly one. */
export function suiteInText(text: string): string {
  const found = new Set([...text.matchAll(/\b(?:suite|ste\.?)\s*:?\s*#?\s*([a-z]?-?\d+[a-z]?)(?![a-z0-9])/gi)].map((m) => unitKey(m[1])));
  return found.size === 1 ? [...found][0] : "";
}

/** Null when the text doesn't start with a house number, so it can't be compared. */
export function parseAddress(line: string, city = "", zip = ""): Address | null {
  const text = line.replace(/\s+/g, " ").trim();
  const unit = [...text.matchAll(UNIT)][0];
  const street = (unit ? text.slice(0, unit.index) : text).split(",")[0];
  const words = street.toLowerCase().replace(/[.']/g, "").split(/[^a-z0-9]+/).filter(Boolean);
  const number = words.shift();
  if (!number || !/^\d+[a-z]?$/.test(number) || !words.length) return null;
  let direction = "";
  let type = "";
  const last = () => words.at(-1)!;
  if (words.length > 1 && DIRECTIONS[last()]) direction = DIRECTIONS[words.pop()!];
  if (words.length > 1 && TYPES[last()]) type = TYPES[words.pop()!];
  if (!direction && words.length > 1 && DIRECTIONS[words[0]]) direction = DIRECTIONS[words.shift()!];
  return {
    number,
    street: words.join(" "),
    type,
    direction,
    unit: unit ? unitKey(unit[1]) : "",
    city: city.toLowerCase().replace(/\s+/g, " ").trim(),
    zip: /\d{5}/.exec(zip)?.[0] ?? "",
  };
}

/** What listings at this address could share with it. */
export const buildingKey = (a: Address) => `${a.number} ${a.street}`;

export function compareAddresses(permit: Address, listing: Address): UnitMatch | null {
  if (buildingKey(permit) !== buildingKey(listing)) return null;
  if (permit.type && listing.type && permit.type !== listing.type) return null;
  if (permit.direction && listing.direction && permit.direction !== listing.direction) return null;
  if (permit.zip && listing.zip ? permit.zip !== listing.zip : !permit.city || permit.city !== listing.city) {
    return null;
  }
  if (!permit.unit || !listing.unit) return "building";
  return permit.unit === listing.unit ? "suite" : "other_suite";
}
