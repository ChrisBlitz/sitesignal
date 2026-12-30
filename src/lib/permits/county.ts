/**
 * Reads the county's "Issued Building Permit Report" spreadsheet. It decides
 * what each row is; the database decides what that means for the permits held.
 */
import { readSheet } from "read-excel-file/node";
import { type Day } from "@/lib/dates";
import type { ProjectType } from "@/lib/domain";
import { permitSchema, type Permit } from "@/lib/validation/permit";
import { MAX_COUNTY_BYTES } from "./limits";

export const COUNTY_COLUMNS = [
  "Permit Number",
  "Permit Issue Date",
  "Address",
  "Parcel Number",
  "Subdivision",
  "Permit Type",
  "Permit Work Class",
  "Permit Description",
  "Permit Status",
  "Permit Square Feet",
  "Structure Type",
  "Estimated Construction Cost",
  "Contact Type",
  "Contact Company Name",
  "Contact First Name",
  "Contact Last Name",
] as const;

export const MAX_COUNTY_ROWS = 5000;
/** What the file may unpack to, so a tiny upload can't fill the server's memory. */
const MAX_UNPACKED_BYTES = 20_000_000;
const MAX_CELL_CHARACTERS = 10_000;

export const WORK_CLASSES: Record<string, ProjectType> = {
  "Tenant Fit-Up": "tenant_improvement",
  Alteration: "interior_alteration",
  "Change of Use": "change_of_use",
  "Occupancy Only": "occupancy_only",
  "New Construction": "new_construction",
};
export const STATUSES = ["Issued", "Finaled", "Issued Certificate of Occupancy"];
const EXCLUDED_STRUCTURES = /^(multi-family|single-family|other - residential|data center|temporary)/i;

export interface CountyRow {
  /** Its number in the spreadsheet, where the headings are row 1. */
  row: number;
  permitNumber: string;
  address: string;
  /** What to do with it if no permit holds its number yet. */
  kind: "import" | "left_out" | "invalid" | "repeat";
  problems: string[];
  /** Why it isn't imported. */
  reason?: string;
  /** The county's row, by heading. */
  record: Record<string, string>;
  /** The permit fields it gives, as far as they can be read. */
  compare: {
    address: string;
    city: string;
    project_type: string;
    issue_date: string;
    applicant: string;
    description: string;
  };
}

export type CountyResult =
  | { ok: false; error: string }
  | { ok: true; rows: CountyRow[]; extraColumns: string[] };

const fail = (error: string): CountyResult => ({ ok: false, error });
export const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();
export const titleCase = (value: string) =>
  value.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, gap: string, letter: string) => gap + letter.toUpperCase());

/** The total size the zip's own directory says its files unpack to. Null when it isn't a zip. */
function unpackedSize(file: Buffer): number | null {
  if (file.length < 22 || file.readUInt32LE(0) !== 0x04034b50) return null;
  let end = file.length - 22;
  while (end >= 0 && file.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) return null;
  const entries = file.readUInt16LE(end + 10);
  let at = file.readUInt32LE(end + 16);
  let total = 0;
  for (let index = 0; index < entries; index += 1) {
    if (at + 46 > file.length || file.readUInt32LE(at) !== 0x02014b50) return null;
    total += file.readUInt32LE(at + 24);
    at += 46 + file.readUInt16LE(at + 28) + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32);
  }
  return total;
}

const text = (cell: unknown): string => {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? "" : cell.toISOString().slice(0, 10);
  // The county writes a line break as an escaped return and a literal one. The reader
  // keeps both returns, where Excel shows one break.
  return String(cell).replace(/\r+\n/g, "\n");
};

/** A date cell, or the day number Excel stores when the cell isn't styled as a date. */
function day(value: string): Day | "" {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (!/^\d{5}(\.\d+)?$/.test(value)) return "";
  return new Date(Date.UTC(1899, 11, 30 + Math.floor(Number(value)))).toISOString().slice(0, 10);
}

/** "21580 ATLANTIC BLVD Unit: 100\nSTERLING, VA 20166" into street and city. */
function splitAddress(value: string): { address: string; city: string } {
  const lines = value.split(/\r\n|\r|\n/).map(oneLine).filter(Boolean);
  const last = /^(.+?),\s*VA\b[\s\d-]*$/i.exec(lines.at(-1) ?? "");
  if (!last || lines.length < 2) return { address: oneLine(value), city: "" };
  return { address: lines.slice(0, -1).join(", "), city: titleCase(last[1]) };
}

function readRow(
  record: Record<string, string>,
  row: number,
  authority: { id: string; countyId: string },
  sourceUrl: string,
): CountyRow {
  const get = (column: (typeof COUNTY_COLUMNS)[number]) => oneLine(record[column] ?? "");
  const { address, city } = splitAddress(record.Address ?? "");
  const person = [get("Contact First Name"), get("Contact Last Name")].filter(Boolean).join(" ");
  const applicant = [get("Contact Company Name"), person].filter(Boolean).join(", ").slice(0, 200);
  const workClass = get("Permit Work Class");
  const type = Object.hasOwn(WORK_CLASSES, workClass) ? WORK_CLASSES[workClass] : undefined;
  const base = {
    row,
    permitNumber: get("Permit Number"),
    address,
    record,
    compare: {
      address,
      city,
      project_type: type ?? workClass,
      issue_date: day(get("Permit Issue Date")),
      applicant,
      description: (record["Permit Description"] ?? "").replace(/\r\n?/g, "\n").trim(),
    },
  };
  const leftOut = (reason: string): CountyRow => ({ ...base, kind: "left_out", problems: [], reason });
  const invalid = (problems: string[]): CountyRow => ({ ...base, kind: "invalid", problems });

  if (!base.permitNumber) return invalid(["Enter the permit number."]);
  if (get("Permit Type") !== "Building (Commercial)") return leftOut("Not a commercial building permit");
  if (!type) return leftOut(`Work class: ${workClass || "none"}`);
  if (EXCLUDED_STRUCTURES.test(get("Structure Type"))) return leftOut(`Structure type: ${get("Structure Type")}`);
  if (!STATUSES.includes(get("Permit Status"))) return leftOut(`Permit status: ${get("Permit Status") || "none"}`);

  const parsed = permitSchema.safeParse({
    permitNumber: base.permitNumber,
    issuingAuthorityId: authority.id,
    countyId: authority.countyId,
    address,
    city,
    projectType: type,
    issueDate: base.compare.issue_date,
    applicant,
    description: base.compare.description,
    sourceUrl,
  });
  if (!parsed.success) {
    // One message a field is enough.
    const problems = new Map<PropertyKey, string>();
    for (const issue of parsed.error.issues) {
      if (!problems.has(issue.path[0])) problems.set(issue.path[0], issue.message);
    }
    if (!city) problems.set("city", "The address doesn't end in a city and VA.");
    return invalid([...problems.values()]);
  }
  const permit: Permit = parsed.data;
  return {
    ...base,
    permitNumber: permit.permitNumber,
    kind: "import",
    problems: [],
    compare: {
      ...base.compare,
      address: permit.address,
      city: permit.city,
      applicant: permit.applicant,
      description: permit.description,
    },
  };
}

export async function readCountyReport(
  file: Buffer,
  authority: { id: string; countyId: string },
  sourceUrl: string,
): Promise<CountyResult> {
  const unreadable = "That isn't a readable Excel file. Download the county's .xlsx report again.";
  if (file.length > MAX_COUNTY_BYTES) return fail("That file is too large. The limit is 750 KB.");
  const size = unpackedSize(file);
  if (size === null) return fail(unreadable);
  if (size > MAX_UNPACKED_BYTES) return fail("That file unpacks to far more than a county report.");

  let sheet: unknown[][];
  try {
    // Nothing is trimmed or turned into a number, so the row is kept as written.
    sheet = await readSheet(file, { trim: false, parseNumber: (value: string) => value });
  } catch {
    return fail(unreadable);
  }

  const [header = [], ...body] = sheet;
  const names = header.map((name) => oneLine(text(name)));
  const missing = COUNTY_COLUMNS.filter((column) => !names.includes(column));
  if (missing.length) return fail(`This isn't the county's permit report. Missing columns: ${missing.join(", ")}.`);
  const repeated = names.filter((name, index) => name && names.indexOf(name) !== index);
  if (repeated.length) return fail(`Columns appear twice: ${[...new Set(repeated)].join(", ")}.`);

  const filled = body
    .map((cells, index) => ({ cells: cells.map(text), row: index + 2 }))
    .filter(({ cells }) => cells.some((value) => value.trim()));
  if (!filled.length) return fail("The file has no rows below the headings.");
  if (filled.length > MAX_COUNTY_ROWS) return fail(`The file has more than ${MAX_COUNTY_ROWS} rows.`);
  if (filled.some(({ cells }) => cells.some((value) => value.length > MAX_CELL_CHARACTERS || value.includes("\0")))) {
    return fail("A cell holds more than a county report ever would.");
  }

  const rows = filled.map(({ cells, row }) => {
    const record = Object.fromEntries(
      names.flatMap((name, index) => (name ? [[name, cells[index] ?? ""]] : [])),
    );
    return readRow(record, row, authority, sourceUrl);
  });

  // The same number twice: identical rows are one; different ones can't be trusted.
  const byNumber = Map.groupBy(
    rows.filter((row) => row.permitNumber),
    (row) => row.permitNumber.toLowerCase(),
  );
  for (const [, same] of byNumber) {
    if (same.length === 1) continue;
    const [first, ...rest] = same;
    const identical = rest.every((row) => JSON.stringify(row.record) === JSON.stringify(first.record));
    for (const row of identical ? rest : same) {
      const others = same.filter((other) => other !== row).map((other) => other.row);
      row.kind = identical ? "repeat" : "invalid";
      row.reason = undefined;
      row.problems = [
        identical
          ? `Same as row ${first.row}.`
          : `This permit number is also on row ${others.join(", ")} with different details.`,
      ];
    }
  }

  return {
    ok: true,
    rows,
    extraColumns: names.filter((name) => name && !(COUNTY_COLUMNS as readonly string[]).includes(name)),
  };
}
