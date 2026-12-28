"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/permissions";
import { MAX_CSV_BYTES, readPermitCsv, type CsvRow } from "@/lib/permits/csv";
import { listAuthorities, listCounties } from "@/lib/permits/queries";
import { createClient } from "@/lib/supabase/server";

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
