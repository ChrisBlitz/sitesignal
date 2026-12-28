import Papa from "papaparse";
import { PROJECT_TYPES } from "@/lib/domain";
import { permitSchema, type Permit } from "@/lib/validation/permit";

export const CSV_COLUMNS = [
  "permit_number",
  "address",
  "city",
  "county",
  "project_type",
  "issue_date",
  "issuing_authority",
  "source_url",
  "description",
] as const;
/** May be left out, so files written before it was added still import. */
export const OPTIONAL_CSV_COLUMNS = ["applicant"] as const;
type Column = (typeof CSV_COLUMNS)[number] | (typeof OPTIONAL_CSV_COLUMNS)[number];
const KNOWN_COLUMNS: readonly Column[] = [...CSV_COLUMNS, ...OPTIONAL_CSV_COLUMNS];

export const MAX_CSV_ROWS = 500;
export const MAX_CSV_BYTES = 500_000;

/** One data row. `row` is its number in a spreadsheet, where the header is row 1. */
export interface CsvRow {
  row: number;
  permitNumber: string;
  address: string;
  /** Null when the row has problems. */
  permit: Permit | null;
  problems: string[];
  /** It repeats an earlier row of the same file. */
  repeat?: true;
}

export type CsvResult =
  | { ok: false; error: string }
  | { ok: true; rows: CsvRow[]; ignoredColumns: string[] };

const COLUMN_FOR_FIELD: Partial<Record<keyof Permit, Column>> = {
  permitNumber: "permit_number",
  issuingAuthorityId: "issuing_authority",
  applicant: "applicant",
  address: "address",
  city: "city",
  countyId: "county",
  projectType: "project_type",
  issueDate: "issue_date",
  description: "description",
  sourceUrl: "source_url",
};

const key = (value: string) => value.trim().toLowerCase().replace(/[\s_]+/g, " ");

export interface CsvAuthority {
  id: string;
  countyId: string;
  /** Accepted spellings, including the official name. */
  aliases: string[];
}

const projectTypes = new Map(
  Object.entries(PROJECT_TYPES).flatMap(([value, label]) => [
    [key(value), value],
    [key(label), value],
  ]),
);

/**
 * Reads a CSV and checks every row with the same rules as manual entry.
 * Duplicates against the database are found separately.
 */
export function readPermitCsv(
  text: string,
  counties: { id: string; name: string }[],
  authorities: CsvAuthority[],
): CsvResult {
  const fail = (error: string): CsvResult => ({ ok: false, error });
  if (new TextEncoder().encode(text).length > MAX_CSV_BYTES) {
    return fail("That file is too large. Split it into files under 500 KB.");
  }
  if (text.includes("\uFFFD") || text.includes("\0")) {
    return fail("That isn't a readable text file. Save it as CSV UTF-8.");
  }

  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { delimiter: "," });
  if (parsed.errors.some((error) => error.type === "Quotes")) {
    return fail("A quotation mark in the file isn't closed, so the rows can't be read.");
  }

  const [header = [], ...records] = parsed.data;
  const names = header.map((name) => name.trim().toLowerCase());
  const missing = CSV_COLUMNS.filter((column) => !names.includes(column));
  if (missing.length) return fail(`Missing columns: ${missing.join(", ")}.`);
  const repeated = KNOWN_COLUMNS.filter((column) => names.indexOf(column) !== names.lastIndexOf(column));
  if (repeated.length) return fail(`Columns appear twice: ${repeated.join(", ")}.`);

  const filled = records
    .map((values, index) => ({ values, row: index + 2 }))
    .filter(({ values }) => values.some((value) => value.trim()));
  if (!filled.length) return fail("The file has no rows below the header.");
  if (filled.length > MAX_CSV_ROWS) {
    return fail(`The file has ${filled.length} rows. Import at most ${MAX_CSV_ROWS} at a time.`);
  }

  const countyIds = new Map(counties.map((county) => [key(county.name), county.id]));
  const bySpelling = new Map(
    authorities.flatMap((authority) => authority.aliases.map((alias) => [key(alias), authority])),
  );
  const seen = new Map<string, number>();

  const rows = filled.map(({ values, row }): CsvRow => {
    const cell = (column: Column) => (values[names.indexOf(column)] ?? "").trim();
    const base = { row, permitNumber: cell("permit_number"), address: cell("address") };
    // A stray comma shifts every value after it, so nothing else can be trusted.
    if (values.length !== header.length) {
      const problem = `Has ${values.length} values for ${header.length} columns. Check for a comma that needs quotes.`;
      return { ...base, permit: null, problems: [problem] };
    }

    const county = cell("county");
    const type = cell("project_type");
    const named = cell("issuing_authority");
    const authority = bySpelling.get(key(named));
    const countyId = countyIds.get(key(county).replace(/ county$/, "")) ?? "";
    const result = permitSchema.safeParse({
      permitNumber: cell("permit_number"),
      issuingAuthorityId: authority?.id ?? "",
      address: cell("address"),
      city: cell("city"),
      countyId,
      projectType: projectTypes.get(key(type)) ?? "",
      issueDate: cell("issue_date"),
      applicant: cell("applicant"),
      description: cell("description"),
      sourceUrl: cell("source_url"),
    });

    const problems = new Map<Column, string>();
    for (const column of CSV_COLUMNS) {
      if (!cell(column)) problems.set(column, `Missing ${column}.`);
    }
    for (const issue of result.error?.issues ?? []) {
      const column = COLUMN_FOR_FIELD[issue.path[0] as keyof Permit];
      if (!column || problems.has(column)) continue;
      if (column === "county") problems.set(column, `Unknown county "${county}".`);
      else if (column === "issuing_authority") problems.set(column, `Unknown issuing authority "${named}".`);
      else if (column === "project_type") problems.set(column, `Unknown project type "${type}".`);
      else if (column === "issue_date" && !/^\d{4}-\d{2}-\d{2}$/.test(cell(column))) {
        problems.set(column, "Write the issue date as YYYY-MM-DD.");
      } else if (column === "issue_date" && issue.message === "Enter the issue date.") {
        problems.set(column, "That issue date doesn't exist.");
      } else problems.set(column, issue.message);
    }
    if (authority && countyId && authority.countyId !== countyId) {
      problems.set("county", `${named} doesn't issue permits in ${county}.`);
    }
    if (!result.success || problems.size) {
      return { ...base, permit: null, problems: [...problems.values()] };
    }

    const permit = result.data;
    const identity = `${permit.issuingAuthorityId}\n${permit.permitNumber}`.toLowerCase();
    const first = seen.get(identity);
    if (first) {
      return { ...base, permit: null, repeat: true, problems: [`Same permit as row ${first}.`] };
    }
    seen.set(identity, row);
    return { ...base, permit, problems: [] };
  });

  const ignoredColumns = names.filter((name) => name && !(KNOWN_COLUMNS as readonly string[]).includes(name));
  return { ok: true, rows, ignoredColumns };
}
