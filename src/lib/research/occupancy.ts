/**
 * Whether the business is at the address now, which is a different question from
 * which business it is. Worked out from the evidence held; never a confirmation.
 */
import type { Grade, Match } from "@/lib/enrichment/grade";

export const OCCUPANCY = {
  strong: "Strongly supported",
  likely: "Likely",
  conflicting: "Conflicting",
  outdated: "Outdated evidence",
  unknown: "Unknown",
} as const;
export type Occupancy = keyof typeof OCCUPANCY;

export function assessOccupancy(grade: Grade | null, match: Match | undefined): { status: Occupancy; reasons: string[] } {
  if (grade === "C") return { status: "conflicting", reasons: ["The sources disagree, or several businesses fit."] };
  if (!match) return { status: "unknown", reasons: ["No source settles which business is there."] };
  if (match.stale && !match.countyAccount) {
    return { status: "outdated", reasons: ["Every listing for it is over a year old."] };
  }
  if (match.unitMatch !== "suite") {
    return { status: "unknown", reasons: ["It is listed in the building, not at this suite."] };
  }
  const atSuite = match.sources.filter((s) => s.facts.includes("suite"));
  // An address with no suite: every source at the address counts.
  const sources = atSuite.length ? atSuite : match.sources;
  const independent = new Set(sources.map((s) => s.origin)).size;
  const county = Boolean(match.countyAccount);
  const own = sources.some((s) => s.provider === "website");
  const reasons = [
    county ? "The county holds a business account for it here." : "",
    own ? "Its own website gives this address." : "",
    match.namedByPermit ? "The permit names it." : "",
    independent > 1 ? `${independent} separate sources list it here.` : "",
  ].filter(Boolean);
  if ((county || own) && independent > 1) return { status: "strong", reasons };
  if (county || own || match.namedByPermit || independent > 1) return { status: "likely", reasons };
  return { status: "unknown", reasons: ["One directory lists it here, which may be out of date."] };
}
