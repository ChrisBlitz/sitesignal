/**
 * Permits from Loudoun County's public map service (LandMARC Permits Issued).
 *
 * It holds permits that are in "Issued" status on the day it is read, and has no
 * structure type or applicant, both of which the monthly spreadsheet has. What
 * it gives is mapped to the same rows the spreadsheet upload produces, so the
 * database applies one set of import rules to both.
 */
import { z } from "zod";
import { oneLine, STATUSES, titleCase, WORK_CLASSES, type CountyRow } from "@/lib/permits/county";
import { permitSchema } from "@/lib/validation/permit";

export const SERVICE_URL =
  "https://logis.loudoun.gov/gis/rest/services/LMARC/LandMARC_Permits/MapServer/1";
export const SOURCE_NAME = "Loudoun County GIS";
/** The database takes at most this many rows at once. */
export const MAX_ROWS = 5000;
const PAGE = 2000;

const text = z.string().nullish().transform((value) => value ?? "");
export const featureSchema = z.object({
  PermitNumber: text,
  PermitType: text,
  PermitStatus: text,
  PermitWorkClass: text,
  ADDRESSLINE1: text,
  ADDRESSLINE2: text,
  STREETTYPE: text,
  PREDIRECTION: text,
  POSTDIRECTION: text,
  UNITORSUITE: text,
  CITY: text,
  DESCRIPTION: text,
  ISSUEDATE: z.number().nullish(),
  SQUAREFEET: z.number().nullish(),
  VALUE: z.number().nullish(),
});
export type Feature = z.infer<typeof featureSchema>;

const FIELDS = Object.keys(featureSchema.shape).join(",");

const answerSchema = z.object({
  features: z.array(z.object({ attributes: featureSchema })),
  exceededTransferLimit: z.boolean().optional(),
});

/** Commercial building permits issued since a day, in the work classes SiteSignal imports. */
export function queryFor(since: string): URLSearchParams {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new Error("Not a date");
  const classes = Object.keys(WORK_CLASSES).map((name) => `'${name}'`).join(",");
  return new URLSearchParams({
    where: `ISSUEDATE >= DATE '${since}' AND PermitType = 'Building (Commercial)' AND PermitWorkClass IN (${classes})`,
    outFields: FIELDS,
    returnGeometry: "false",
    orderByFields: "ID",
    f: "json",
  });
}

export async function fetchFeatures(
  since: string,
  { base = SERVICE_URL, send = fetch, pauseMs = 2000 } = {},
): Promise<Feature[]> {
  const all: Feature[] = [];
  for (let offset = 0; offset <= MAX_ROWS; offset += PAGE) {
    const query = queryFor(since);
    query.set("resultOffset", String(offset));
    query.set("resultRecordCount", String(PAGE));
    const response = await send(`${base}/query?${query}`, {
      headers: { "User-Agent": "research-client" },
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`The county service answered ${response.status}`);
    // It reports its own errors with status 200.
    const answer = answerSchema.safeParse(await response.json());
    if (!answer.success) throw new Error("The county service answered in an unexpected form");
    all.push(...answer.data.features.map((feature) => feature.attributes));
    if (!answer.data.exceededTransferLimit) {
      if (!all.length) throw new Error("The county service returned no permits");
      return all;
    }
    await new Promise((done) => setTimeout(done, pauseMs));
  }
  throw new Error("The county service has more permits than one run can take. Shorten the period.");
}

/*
 * The spreadsheet's structure type is what leaves out apartments and data
 * centres. Without it, the permit's own words do. Measured on 2026: these drop
 * 1,407 of 1,522 such rows and 2 of 444 permits the spreadsheet rules import.
 */
const HOME = /^\s*(apartment|condo(minium)?|town ?ho(me|use))\b|^removal and restoration of/i;
const SHARED_ROOM =
  /common area|amenit|unoccupied|\bbike\b|leasing|club ?room|fitness|coworking|lobby|trash|mail ?room|\bpool\b|storage|sales office|attic/i;

const EASTERN = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });

const streetOf = (f: Feature) =>
  [f.ADDRESSLINE1, f.PREDIRECTION, f.ADDRESSLINE2, f.STREETTYPE, f.POSTDIRECTION]
    .map(oneLine)
    .filter(Boolean)
    .join(" ");

export function rowsFromFeatures(
  features: Feature[],
  authority: { id: string; countyId: string },
  sourceUrl = SERVICE_URL,
): CountyRow[] {
  const homes = new Set(
    features.filter((f) => HOME.test(f.DESCRIPTION)).map((f) => `${streetOf(f)}|${oneLine(f.CITY)}`),
  );
  const seen = new Set<string>();
  return features.map((feature, index) => {
    const row = index + 2;
    const number = oneLine(feature.PermitNumber);
    const unit = oneLine(feature.UNITORSUITE);
    const address = [streetOf(feature), unit && `Unit: ${unit}`].filter(Boolean).join(" ");
    const city = titleCase(oneLine(feature.CITY));
    const workClass = oneLine(feature.PermitWorkClass);
    const type = Object.hasOwn(WORK_CLASSES, workClass) ? WORK_CLASSES[workClass] : undefined;
    const issued = feature.ISSUEDATE ? EASTERN.format(new Date(feature.ISSUEDATE)) : "";
    const description = feature.DESCRIPTION.replace(/\r\n?/g, "\n").trim();
    const record: Record<string, string> = {
      _source: SOURCE_NAME,
      "Permit Number": number,
      "Permit Issue Date": issued,
      Address: `${address}\n${city}, VA`,
      "Permit Type": oneLine(feature.PermitType),
      "Permit Work Class": workClass,
      "Permit Description": description,
      "Permit Status": oneLine(feature.PermitStatus),
      "Permit Square Feet": feature.SQUAREFEET ? String(feature.SQUAREFEET) : "",
      "Estimated Construction Cost": feature.VALUE ? String(feature.VALUE) : "",
    };
    const base = {
      row,
      permitNumber: number,
      address,
      record,
      compare: {
        address,
        city,
        project_type: type ?? workClass,
        issue_date: issued,
        applicant: "",
        description,
      },
    };
    const leftOut = (reason: string): CountyRow => ({ ...base, kind: "left_out", problems: [], reason });
    const invalid = (problems: string[]): CountyRow => ({ ...base, kind: "invalid", problems });

    if (!number) return invalid(["Enter the permit number."]);
    const key = number.toLowerCase();
    if (seen.has(key)) return { ...base, kind: "repeat", problems: [] };
    seen.add(key);
    if (oneLine(feature.PermitType) !== "Building (Commercial)") return leftOut("Not a commercial building permit");
    if (!type) return leftOut(`Work class: ${workClass || "none"}`);
    if (!STATUSES.includes(oneLine(feature.PermitStatus))) return leftOut("Permit status");
    if (HOME.test(description)) return leftOut("Residential, by its description");
    if (homes.has(`${streetOf(feature)}|${oneLine(feature.CITY)}`) && SHARED_ROOM.test(description)) {
      return leftOut("Shared room in an apartment building");
    }

    const parsed = permitSchema.safeParse({
      permitNumber: number,
      issuingAuthorityId: authority.id,
      countyId: authority.countyId,
      address,
      city,
      projectType: type,
      issueDate: issued,
      applicant: "",
      description,
      sourceUrl,
    });
    if (!parsed.success) return invalid(parsed.error.issues.map((issue) => issue.message));
    return { ...base, permitNumber: parsed.data.permitNumber, kind: "import", problems: [] };
  });
}
