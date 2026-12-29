"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { readCountyReport, type CountyRow } from "@/lib/permits/county";
import { MAX_CSV_BYTES, readPermitCsv, type CsvRow } from "@/lib/permits/csv";
import { MAX_COUNTY_BYTES } from "@/lib/permits/limits";
import { listAuthorities, listCounties } from "@/lib/permits/queries";
import { createClient } from "@/lib/supabase/server";
import { permitSchema } from "@/lib/validation/permit";

export type RowOutcome = "ready" | "imported" | "duplicate" | "invalid" | "failed";

export interface ReportRow {
  row: number;
  permitNumber: string;
  address: string;
  outcome: RowOutcome;
  problems: string[];
}

export type ImportReport =
  | { ok: false; error: string }
  | { ok: true; rows: ReportRow[]; ignoredColumns: string[] };

const textSchema = z.string().max(MAX_CSV_BYTES);

/**
 * The preview and the import run the same code on the file itself, so nothing
 * the browser says about a row is trusted.
 */
async function run(input: unknown, commit: boolean, fileName: unknown = ""): Promise<ImportReport> {
  const text = textSchema.safeParse(input);
  if (!text.success) {
    return { ok: false, error: "That file is too large. Split it into files under 500 KB." };
  }
  const [counties, authorities] = await Promise.all([listCounties(), listAuthorities()]);
  const read = readPermitCsv(text.data, counties, authorities);
  if (!read.ok) return read;

  const valid = read.rows.flatMap(({ row, permit }) =>
    permit
      ? [
          {
            row,
            permit_number: permit.permitNumber,
            issuing_authority_id: permit.issuingAuthorityId,
            applicant: permit.applicant,
            address: permit.address,
            city: permit.city,
            county_id: permit.countyId,
            project_type: permit.projectType,
            issue_date: permit.issueDate,
            description: permit.description,
            source_url: permit.sourceUrl,
          },
        ]
      : [],
  );

  const supabase = await createClient();
  const name = z.string().max(1000).catch("").parse(fileName).slice(0, 200);
  const { data, error } = await supabase.rpc("import_permits", {
    p_rows: valid,
    p_commit: commit,
    p_file_name: name,
    // Rows this file check turned away, so the import record accounts for every row.
    p_invalid: read.rows.filter((row) => !row.permit).length,
  });
  if (error) {
    return {
      ok: false,
      // The function is one transaction, so an error means nothing was saved.
      error: commit
        ? "The import didn't run and no permits were added. Try again in a minute."
        : "Couldn't check the file. Try again in a minute.",
    };
  }
  if (commit) revalidatePath("/admin", "layout");

  const outcomes = new Map(data.map((result) => [result.row_number, result.outcome as RowOutcome]));
  return {
    ok: true,
    ignoredColumns: read.ignoredColumns,
    rows: read.rows.map((row) => report(row, outcomes.get(row.row))),
  };
}

function report(
  { row, permitNumber, address, permit, problems, repeat }: CsvRow,
  found?: RowOutcome,
): ReportRow {
  const base = { row, permitNumber, address };
  if (!permit) return { ...base, outcome: repeat ? "duplicate" : "invalid", problems };
  // A valid row the database said nothing about is never counted as a success.
  const outcome = found ?? "failed";
  const why =
    outcome === "duplicate"
      ? ["Already added."]
      : outcome === "failed"
        ? ["The database refused this row."]
        : [];
  return { ...base, outcome, problems: why };
}

export async function previewImport(text: unknown): Promise<ImportReport> {
  await requireAdmin();
  return run(text, false);
}

export async function importPermits(text: unknown, fileName: unknown): Promise<ImportReport> {
  await requireAdmin();
  return run(text, true, fileName);
}

export type CountyOutcome =
  | "ready"
  | "imported"
  | "duplicate"
  | "changed"
  | "awaiting_review"
  | "previously_removed"
  | "invalid"
  | "failed";

export interface CountyReportRow {
  row: number;
  permitNumber: string;
  address: string;
  outcome: CountyOutcome;
  problems: string[];
  differences: Record<string, { from: string; to: string }>;
  /** Tells whether two files hold the same row for a permit. */
  fingerprint: string;
}

export type CountyImportReport =
  | { ok: false; error: string }
  | {
      ok: true;
      /** Every row but the left out ones, which are only counted. */
      rows: CountyReportRow[];
      leftOut: { reason: string; count: number }[];
      extraColumns: string[];
    };

type CountyResultRow = { row_number: number; outcome: string; differences: unknown };

const AUTHORITY = "Loudoun County Department of Building and Development";

const WHY: Partial<Record<CountyOutcome, string>> = {
  duplicate: "Already added.",
  changed: "Already added, but the county's row is different. Your permit is not changed.",
  awaiting_review: "Already added. An earlier county change is waiting for review.",
  previously_removed: "Removed earlier, so it isn't added again.",
  failed: "The database refused this row.",
};

/** As with CSV, the preview and the import both start from the file itself. */
async function runCounty(form: unknown, commit: boolean): Promise<CountyImportReport> {
  const fail = (error: string): CountyImportReport => ({ ok: false, error });
  if (!(form instanceof FormData)) return fail("Choose the county's Excel file.");
  const file = form.get("file");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".xlsx")) {
    return fail("Choose the county's Excel file (.xlsx).");
  }
  if (file.size > MAX_COUNTY_BYTES) return fail("That file is too large. The limit is 750 KB.");
  const source = permitSchema.shape.sourceUrl.safeParse(form.get("sourceUrl"));
  if (!source.success) return fail("Paste the county's link to this file, starting with https://.");

  const authority = (await listAuthorities()).find((item) => item.name === AUTHORITY);
  if (!authority) return fail("The county's issuing authority isn't active.");

  const bytes = Buffer.from(await file.arrayBuffer());
  const read = await readCountyReport(bytes, authority, source.data);
  if (!read.ok) return read;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_county_permits", {
    p_rows: read.rows.map(({ row, permitNumber, kind, record, compare }) => ({
      row,
      permit_number: permitNumber,
      kind,
      record,
      compare,
    })),
    p_commit: commit,
    p_file_name: file.name.slice(0, 200),
    p_file_sha256: createHash("sha256").update(bytes).digest("hex"),
    p_authority_id: authority.id,
    p_source_url: source.data,
  });
  if (error) {
    return fail(
      commit
        ? "The import didn't run and no permits were added. Try again in a minute."
        : "Couldn't check the file. Try again in a minute.",
    );
  }
  if (commit) revalidatePath("/admin", "layout");
  // One value rather than a set of rows, so a long month isn't cut off at the API's row limit.
  return countyReport(read.rows, data as unknown as CountyResultRow[], read.extraColumns);
}

/** Spacing and empty cells don't count, as when the database compares two county rows. */
function fingerprint(record: Record<string, string>): string {
  const cells = Object.entries(record)
    .map(([column, value]) => [column, value.replace(/\s+/g, " ").trim()] as const)
    .filter(([, value]) => value)
    .sort(([a], [b]) => a.localeCompare(b));
  return createHash("sha256").update(JSON.stringify(cells)).digest("hex");
}

function countyReport(
  rows: CountyRow[],
  results: CountyResultRow[],
  extraColumns: string[],
): CountyImportReport {
  const found = new Map(results.map((result) => [result.row_number, result]));
  const leftOut = new Map<string, number>();
  const shown: CountyReportRow[] = [];
  for (const { row, permitNumber, address, problems, reason, record } of rows) {
    const result = found.get(row);
    // A row the database said nothing about is never counted as a success.
    const outcome = (result?.outcome ?? "failed") as CountyOutcome | "left_out";
    if (outcome === "left_out") {
      leftOut.set(reason ?? "Other", (leftOut.get(reason ?? "Other") ?? 0) + 1);
      continue;
    }
    const why = WHY[outcome];
    shown.push({
      row,
      permitNumber,
      address,
      outcome,
      problems: outcome === "invalid" || (outcome === "duplicate" && problems.length) ? problems : why ? [why] : [],
      differences: (result?.differences ?? {}) as CountyReportRow["differences"],
      fingerprint: fingerprint(record),
    });
  }
  return {
    ok: true,
    rows: shown,
    leftOut: [...leftOut].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    extraColumns,
  };
}

export async function previewCountyImport(form: unknown): Promise<CountyImportReport> {
  await requireAdmin();
  return runCounty(form, false);
}

export async function importCountyPermits(form: unknown): Promise<CountyImportReport> {
  await requireAdmin();
  return runCounty(form, true);
}
