/** Records that may be one business. Suggestions only: nothing is ever merged automatically. */

/** Hosts many unrelated businesses publish under. */
export const SHARED_HOSTS = new Set([
  "facebook.com", "instagram.com", "linkedin.com", "yelp.com", "google.com",
  "sites.google.com", "linktr.ee", "x.com", "twitter.com",
]);

/** The database's business_key: how lead duplicates already compare names. */
export function nameKey(name: string): string {
  const plain = name
    .toLowerCase()
    .replace(/['’.]/g, "")
    .replaceAll("&", " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return plain.replace(/( (llc|pllc|inc|incorporated|ltd|llp|pc))+$/, "") || name.trim().toLowerCase();
}

export interface Business {
  id: string;
  name: string;
  legal_name: string;
  other_names: string[];
  domain: string | null;
  merged_into_id: string | null;
}

export interface Pair {
  first: Business;
  second: Business;
  strength: "likely" | "possible";
  reason: string;
}

const pairKey = (a: string, b: string) => [a, b].sort().join(" ");

export function duplicatePairs(
  businesses: Business[],
  sharedLocations: [string, string][],
  different: [string, string][],
): Pair[] {
  const here = new Set(sharedLocations.map(([a, b]) => pairKey(a, b)));
  const not = new Set(different.map(([a, b]) => pairKey(a, b)));
  const groups = businesses
    .filter((b) => !b.merged_into_id)
    .map((root) => {
      const all = [root, ...businesses.filter((b) => b.merged_into_id === root.id)];
      return {
        root,
        ids: all.map((b) => b.id),
        names: new Set(all.flatMap((b) => [b.name, b.legal_name, ...b.other_names]).filter(Boolean).map(nameKey)),
        domains: new Set(all.map((b) => b.domain).filter((d) => d && !SHARED_HOSTS.has(d))),
      };
    });

  return groups.flatMap((a, index) =>
    groups.slice(index + 1).flatMap((b): Pair[] => {
      if (a.ids.some((x) => b.ids.some((y) => not.has(pairKey(x, y))))) return [];
      const domain = [...a.domains].find((d) => b.domains.has(d));
      const named = [...a.names].some((n) => b.names.has(n));
      const together = here.has(pairKey(a.root.id, b.root.id));
      const pair = { first: a.root, second: b.root };
      if (domain) return [{ ...pair, strength: "likely", reason: `Same website: ${domain}` }];
      if (named && together) return [{ ...pair, strength: "likely", reason: "Same name at the same location" }];
      if (named) {
        return [{ ...pair, strength: "possible", reason: "Same name at different locations: one business with two sites, or two businesses" }];
      }
      return [];
    }),
  );
}
