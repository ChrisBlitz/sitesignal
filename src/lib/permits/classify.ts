/**
 * Sorts permits by how worth researching they are, from the permit's own words.
 * It is a guess for ordering the research queue, never a qualification: nothing
 * here verifies a business, a contact or a need for cleaning, and nothing is stored.
 *
 * To change a rule, edit the lists and points below and the tests with them.
 */
import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";

export const PERMIT_CLASSES = {
  relevant: "Relevant",
  possible: "Potentially relevant",
  insufficient: "Insufficient information",
  excluded: "Excluded",
} as const;
export type PermitClass = keyof typeof PERMIT_CLASSES;

export const EXCLUSIONS = {
  not_commercial: "Residential, temporary or data center",
  no_tenant_space: "No tenant space involved",
  no_tenant_yet: "No tenant yet",
  not_served: "Business type not served",
} as const;
export type Exclusion = keyof typeof EXCLUSIONS;

export type Confidence = "high" | "medium" | "low";

export const POINTS = {
  medical: 50,
  office: 40,
  tenantFitUp: 30,
  newOccupant: 20,
  alteration: 5,
  unit: 10,
  size: 10,
  conflict: -20,
} as const;
const SIZE_RANGE = { min: 500, max: 20_000 };

const MEDICAL = /\b(medical|dental|dentist\w*|orthodont\w*|clinic|physician\w*|pediatric\w*|therap\w*|chiropract\w*|optometr\w*|urgent care|dermatolog\w*|mental health|behavioral health|counsell?ing|psychiatr\w*|psycholog\w*|orthop(a)?edic\w*|endodont\w*|periodont\w*|oral surg\w*|emergency room)\b/g;
const OFFICE = /\b(office (use|space|suite)|office use only|another office|offices? for|sales office|law (office|firm)|accounting (office|firm)|real estate office|insurance (office|agency)|business center|coworking|professional offices?|office (tenant|renovation)|new offices?(?! building))\b/g;
const OTHER_BUSINESS = /\b(restaurant|dining|deli|fast food|bakery|food service|grocery|brewery|kitchen|retail|store|shop|salon|barber|nail|spa|yoga|fitness|gym|child ?care|day ?care|child day|preschool|montessori|school|church|worship|car wash|gas station|convenience|dealership|warehouse|packaging|group home|wellness studio|veterinar\w*|animal hospital)\b/g;
const NOT_COMMERCIAL = /\b(data cent(er|re)|data halls?|single[- ]family|multi[- ]family|dwellings?|townho(me|use)s?|home being constructed|garage of (a |the )?home|amusement|inflatable|tents?|temporary (structure|trailer|building|office))\b/g;
/** A builder's sales desk in a house or its garage, or one being turned back into a garage. */
const HOME_SALES_OFFICE = /\b(sales office\b[^.]*\bgarage|garage\b[^.]*\bsales office|model (home|lot)s?\b[^.]*\b(garage|office)|(garage|office)\b[^.]*\bmodel (home|lot)s?)\b/g;
const NOT_COMMERCIAL_STRUCTURE = /^(multi-family|single-family|other - residential|data center|temporary)/i;
const NO_TENANT_SPACE = /\b(re-?roof\w*|roof replacement|wastewater|silo|canopy|drain lines|snow melt|helical piers|retaining wall|antennas?|cell tower|solar (panels?|array)|generator|water heater|electrical (equipment|conduit|room|only)|plumbing only|repair of egress)\b/g;
const NO_TENANT_YET = /\b(shell (only|condition|building)|(warm|cold|grey|gray) shell|core and shell|(white|vanilla) box|future (two )?tenants?|demising wall)\b/g;
const NEW_OCCUPANT = /\b(tenant (fit|build)|new tenant|change (in|of) tenant|build-?out)/g;
/** "No change of use" says nothing about a use, so it is dropped before matching. */
const NEGATED = /\bno (change of use|change|construction|alterations?|new work|structural modifications?|cooking|renovations?)\b[^.;,]*/g;

export interface ClassifyInput {
  projectType: ProjectType;
  address: string;
  description: string;
  /** From the county's row, when one is held. */
  structureType?: string;
  squareFeet?: string;
}

export interface Classification {
  class: PermitClass;
  exclusion: Exclusion | null;
  confidence: Confidence;
  /** 0 to 100, for ordering. Excluded permits have none. */
  score: number | null;
  /** What the permit says. */
  fact: string;
  /** What is being guessed from it. */
  assumption: string;
  signals: { label: string; points: number }[];
  against: string[];
  missing: string[];
}

const found = (text: string, pattern: RegExp) => [...new Set(text.match(pattern) ?? [])];
const quoted = (words: string[]) => words.map((word) => `“${word}”`).join(", ");

export function classifyPermit(input: ClassifyInput): Classification {
  const text = input.description.toLowerCase().replace(/\s+/g, " ").replace(NEGATED, " ");
  const type = PROJECT_TYPES[input.projectType];

  const medical = found(text, MEDICAL);
  const office = found(text, OFFICE);
  const served = [...medical, ...office];
  const other = found(text, OTHER_BUSINESS);
  const homeOffice = found(text, HOME_SALES_OFFICE);
  const residential = [...found(text, NOT_COMMERCIAL), ...homeOffice];
  const structure = NOT_COMMERCIAL_STRUCTURE.test(input.structureType ?? "") ? input.structureType! : "";
  const newOccupant = found(text, NEW_OCCUPANT).length > 0;
  // A tenant fit-up is work on a tenant's space, whatever else it mentions.
  const noSpace =
    input.projectType === "tenant_improvement" || newOccupant ? [] : found(text, NO_TENANT_SPACE);
  // A tenant's own fit-up inside a shell building is not an empty shell.
  const noTenant = found(text, NO_TENANT_YET).filter(
    (words) =>
      !(words === "shell building" && input.projectType === "tenant_improvement" && !/\bfuture\b/.test(text)),
  );

  const against = [
    ...(structure ? [`The county lists the structure as ${structure}.`] : []),
    ...(residential.length ? [`Residential, temporary or data center wording: ${quoted(residential)}.`] : []),
    ...(noSpace.length ? [`Work on no tenant space: ${quoted(noSpace)}.`] : []),
    ...(noTenant.length ? [`Space with no tenant yet: ${quoted(noTenant)}.`] : []),
    ...(other.length ? [`Another kind of business: ${quoted(other)}.`] : []),
  ];

  const squareFeet = Number((input.squareFeet ?? "").replaceAll(",", "")) || 0;
  const unit = /\b(unit|suite|ste)\b|#/i.test(input.address);
  const tenantPoints =
    input.projectType === "tenant_improvement"
      ? { label: `${type}`, points: POINTS.tenantFitUp }
      : input.projectType === "change_of_use" || input.projectType === "occupancy_only"
        ? { label: `${type}`, points: POINTS.newOccupant }
        : newOccupant
          ? { label: "The description mentions a new tenant", points: POINTS.newOccupant }
          : input.projectType === "interior_alteration"
            ? { label: `${type}`, points: POINTS.alteration }
            : null;

  const signals = [
    ...(medical.length
      ? [{ label: `Medical or dental named: ${quoted(medical)}`, points: POINTS.medical }]
      : office.length
        ? [{ label: `Office use named: ${quoted(office)}`, points: POINTS.office }]
        : []),
    ...(tenantPoints ? [tenantPoints] : []),
    ...(unit ? [{ label: "The address has a suite or unit", points: POINTS.unit }] : []),
    ...(squareFeet >= SIZE_RANGE.min && squareFeet <= SIZE_RANGE.max
      ? [{ label: `${squareFeet.toLocaleString("en-US")} square feet`, points: POINTS.size }]
      : []),
  ];

  const missing = [
    ...(served.length || other.length ? [] : ["What business will use the space"]),
    ...(squareFeet ? [] : ["Square footage"]),
    ...(unit ? [] : ["Suite or unit number"]),
  ];

  const result = (
    kind: PermitClass,
    confidence: Confidence,
    fact: string,
    assumption: string,
    exclusion: Exclusion | null = null,
  ): Classification => {
    const conflict =
      kind === "possible" && served.length > 0 && against.length > 0
        ? [{ label: "Signals disagree", points: POINTS.conflict }]
        : [];
    const counted = [...signals, ...conflict];
    return {
      class: kind,
      exclusion,
      confidence,
      score:
        kind === "excluded"
          ? null
          : Math.min(100, Math.max(0, counted.reduce((sum, signal) => sum + signal.points, 0))),
      fact,
      assumption,
      signals: counted,
      against,
      missing,
    };
  };
  const excluded = (exclusion: Exclusion, confidence: Confidence, fact: string) =>
    result("excluded", confidence, fact, "Unlikely to be an opportunity for this service.", exclusion);
  const use = medical.length ? "a medical or dental use" : "an office use";

  if (structure || homeOffice.length || (residential.length && !served.length)) {
    return excluded(
      "not_commercial",
      "high",
      `${type}. ${structure ? `Structure: ${structure}.` : `The description mentions ${quoted(residential)}.`}`,
    );
  }
  if (served.length && !against.length) {
    return result(
      "relevant",
      "high",
      `${type}. The description names ${use}: ${quoted(served)}.`,
      "A business of that kind will use the space and may need cleaning. Not verified.",
    );
  }
  if (served.length) {
    return result(
      "possible",
      "low",
      `${type}. The description names ${use}, but also points the other way.`,
      "It may still be an opportunity. Read the description before deciding.",
    );
  }
  if (noSpace.length) {
    return excluded("no_tenant_space", "high", `${type}. The work is ${quoted(noSpace)}.`);
  }
  if (noTenant.length) {
    return excluded("no_tenant_yet", "medium", `${type}. The space is described as ${quoted(noTenant)}.`);
  }
  if (other.length) {
    return excluded(
      "not_served",
      "medium",
      `${type}. The description names another kind of business: ${quoted(other)}.`,
    );
  }
  if (
    newOccupant ||
    input.projectType === "tenant_improvement" ||
    input.projectType === "change_of_use" ||
    input.projectType === "occupancy_only"
  ) {
    return result(
      "possible",
      "medium",
      `${type}. The description doesn't say what kind of business.`,
      "A new or changed occupant may need cleaning. The business type is unknown.",
    );
  }
  return result(
    "insufficient",
    "low",
    `${type}. The description doesn't show who will use the space.`,
    "Nothing can be said without research.",
  );
}
