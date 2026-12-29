"use client";

import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { FileDrop } from "@/components/file-drop";
import { FormField } from "@/components/form-field";
import { ErrorState, TableSkeleton } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { acrossFiles } from "@/lib/permits/batch";
import { MAX_COUNTY_BYTES } from "@/lib/permits/limits";
import type { MarkStyle } from "@/lib/ui/statuses";
import { CountyDifferences } from "../county-differences";
import { importCountyPermits, previewCountyImport, type CountyImportReport, type CountyOutcome } from "./actions";

const MARKS: Record<CountyOutcome, MarkStyle> = {
  ready: { label: "Will import", shape: "half", tone: "teal" },
  imported: { label: "Imported", shape: "solid", tone: "teal" },
  duplicate: { label: "Skipped: duplicate", shape: "dashed", tone: "neutral" },
  changed: { label: "County changed it", shape: "half", tone: "error" },
  awaiting_review: { label: "Awaiting review", shape: "hollow", tone: "neutral" },
  previously_removed: { label: "Skipped: removed earlier", shape: "dashed", tone: "neutral" },
  invalid: { label: "Skipped: needs fixing", shape: "hollow", tone: "error" },
  failed: { label: "Failed", shape: "solid", tone: "error" },
};
/** What needs attention comes first. */
const ORDER: CountyOutcome[] = [
  "failed",
  "changed",
  "invalid",
  "ready",
  "imported",
  "previously_removed",
  "awaiting_review",
  "duplicate",
];

const plural = (count: number) => `${count} ${count === 1 ? "permit" : "permits"}`;
const subscribe = () => () => {};
const REPORTS_PAGE = "https://www.loudoun.gov/1164/Issued-Building-Permit-Reports";
const LOST =
  "We couldn't confirm the import. Choose the file again: permits that were saved will show as duplicates.";

type Report = Extract<CountyImportReport, { ok: true }>;
type Checked = { file: File; report: Report };
type State =
  | { step: "choose"; errors?: string[] }
  | { step: "preview" | "done"; files: Checked[]; errors: string[] };

const TOO_LARGE = "That file is too large. The limit is 750 KB.";

export function CountyForm() {
  const [state, setState] = useState<State>({ step: "choose" });
  const [sourceUrl, setSourceUrl] = useState("");
  const [busy, startTransition] = useTransition();
  const [fileKey, setFileKey] = useState(0);
  const [activity, setActivity] = useState("Checking the file");
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  // Ignores a slow answer about a file that has since been replaced.
  const latest = useRef(0);

  const reset = () => {
    latest.current += 1;
    setFileKey((key) => key + 1);
    setState({ step: "choose" });
  };

  const form = (file: File) => {
    const data = new FormData();
    data.set("file", file);
    data.set("sourceUrl", sourceUrl);
    return data;
  };

  const choose = (chosen: File[]) => {
    const request = ++latest.current;
    if (!chosen.length) return setState({ step: "choose" });
    // In name order, so a later month is compared with an earlier one.
    const files = chosen.toSorted((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const named = (file: File, error: string) => (files.length > 1 ? `${file.name}: ${error}` : error);
    setActivity("Checking the file");
    startTransition(async () => {
      const checked: Checked[] = [];
      const errors: string[] = [];
      for (const [index, file] of files.entries()) {
        if (request !== latest.current) return;
        if (files.length > 1) setActivity(`Checking file ${index + 1} of ${files.length}`);
        // Checked here too, so an oversized file never leaves the browser.
        if (file.size > MAX_COUNTY_BYTES) {
          errors.push(named(file, TOO_LARGE));
          continue;
        }
        try {
          const report = await previewCountyImport(form(file));
          if (report.ok) checked.push({ file, report });
          else errors.push(named(file, report.error));
        } catch {
          errors.push(named(file, "Couldn't check the file. Try again in a minute."));
        }
      }
      if (request !== latest.current) return;
      setState(checked.length ? { step: "preview", files: checked, errors } : { step: "choose", errors });
    });
  };

  const confirm = (files: Checked[], skippedFiles: string[]) => {
    setActivity("Importing");
    startTransition(async () => {
      const imported: Checked[] = [];
      const errors = [...skippedFiles];
      // One at a time: a permit in two files is saved once, then seen as already there.
      for (const [index, { file }] of files.entries()) {
        if (files.length > 1) setActivity(`Importing file ${index + 1} of ${files.length}`);
        const named = (error: string) => (files.length > 1 ? `${file.name}: ${error}` : error);
        try {
          const report = await importCountyPermits(form(file));
          if (report.ok) imported.push({ file, report });
          else errors.push(named(report.error));
        } catch {
          errors.push(named(LOST));
        }
      }
      setState(imported.length ? { step: "done", files: imported, errors } : { step: "choose", errors });
      setFileKey((key) => key + 1);
    });
  };

  const checked = state.step === "choose" ? [] : state.files;
  const errors = state.errors ?? [];
  const several = checked.length > 1;
  const found = checked.map(({ file, report }) => ({ name: file.name, rows: report.rows }));
  // The result of an import already says what happened; only a preview has to foresee it.
  const rows = (
    state.step === "preview" ? acrossFiles(found) : found.flatMap(({ name, rows }) => rows.map((row) => ({ ...row, file: name })))
  )
    .toSorted((a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome) || a.file.localeCompare(b.file) || a.row - b.row);
  const count = (...outcomes: CountyOutcome[]) => rows.filter((row) => outcomes.includes(row.outcome)).length;
  const reasons = new Map<string, number>();
  for (const item of checked.flatMap(({ report }) => report.leftOut)) {
    reasons.set(item.reason, (reasons.get(item.reason) ?? 0) + item.count);
  }
  const leftOut = [...reasons.values()].reduce((sum, n) => sum + n, 0);
  const extraColumns = [...new Set(checked.flatMap(({ report }) => report.extraColumns))];
  const skipped = count("duplicate", "awaiting_review", "previously_removed", "invalid");
  const failed = count("failed");
  const changed = count("changed");
  const problem = state.step === "done" && (failed > 0 || errors.length > 0);
  // A change is saved for review even when there is nothing new to add.
  const saveable = count("ready") + changed;

  return (
    <div className="grid gap-4">
      {state.step !== "done" ? (
        <div className="grid max-w-2xl gap-4">
          <FormField id="source" label="County's link to these files" hint="Saved as each permit's source, for every file you choose.">
            <Input
              id="source"
              type="url"
              value={sourceUrl}
              disabled={!ready || busy}
              placeholder="https://www.loudoun.gov/DocumentCenter/View/…"
              aria-describedby="source-message"
              onChange={(event) => {
                setSourceUrl(event.target.value);
                reset();
              }}
            />
          </FormField>
          <Button
            variant="outline"
            size="sm"
            className="w-fit phone:min-h-11"
            disabled={!ready || busy}
            onClick={() => {
              setSourceUrl(REPORTS_PAGE);
              reset();
            }}
          >
            Use the county&apos;s report page as the link
          </Button>
          <FormField id="county-file" label="County report" hint="The county's .xlsx files, up to 750 KB each. You can choose several at once.">
            <FileDrop
              key={fileKey}
              id="county-file"
              action="Choose county files"
              waiting="First add the county's link above"
              accept=".xlsx"
              multiple
              disabled={!ready || busy || !sourceUrl.trim()}
              aria-describedby="county-file-message"
              onChange={(event) => choose([...(event.target.files ?? [])])}
            />
          </FormField>
        </div>
      ) : null}

      {!busy && errors.length ? (
        <ErrorState
          title={
            state.step === "preview" ? "Some files can't be imported" : checked.length ? "Some files were not imported" : "Not imported"
          }
        >
          {errors.map((error, index) => (
            <span key={index} className="block wrap-anywhere">
              {error}
            </span>
          ))}
        </ErrorState>
      ) : null}

      {busy ? <TableSkeleton rows={4} label={activity} /> : null}

      {!busy && state.step !== "choose" ? (
        <>
          <div
            role={problem ? "alert" : "status"}
            className={
              problem ? "rounded-md border border-error/30 bg-error-surface px-3 py-2" : "rounded-md border bg-surface px-3 py-2"
            }
          >
            <p className="font-medium">
              {state.step === "preview" ? "Preview. Nothing is saved yet." : problem ? "Import finished with problems." : "Import finished."}
            </p>
            <p className="wrap-anywhere">
              {several ? `${checked.length} files: ` : "File: "}
              {checked.map(({ file }) => file.name).join(", ")}.
            </p>
            {several && state.step === "preview" ? (
              <p className="text-muted-on-tint">A permit that differs between these files is flagged for review when imported.</p>
            ) : null}
            <p>
              {state.step === "preview"
                ? `${count("ready")} will import, ${changed} changed by the county, ${skipped} will be skipped, ${leftOut} left out.`
                : `${count("imported")} imported, ${changed} flagged for review, ${skipped} skipped, ${leftOut} left out, ${failed} failed.`}
            </p>
            {extraColumns.length ? (
              <p className="text-muted-on-tint wrap-anywhere">
                New columns, kept with each row: {extraColumns.join(", ")}.
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            {state.step === "preview" ? (
              <>
                <Button disabled={!saveable} onClick={() => confirm(state.files, state.errors)}>
                  {changed
                    ? `Import ${plural(count("ready"))} and flag ${changed}`
                    : `Import ${plural(count("ready"))}`}
                </Button>
                <Button variant="outline" onClick={reset}>
                  Cancel
                </Button>
              </>
            ) : (
              <>
                <Button asChild>
                  <Link href={changed ? "/admin/permits/changes" : "/admin/permits"}>
                    {changed ? "Review county changes" : "View permits"}
                  </Link>
                </Button>
                <Button variant="outline" onClick={reset}>
                  Import more files
                </Button>
              </>
            )}
          </div>

          {reasons.size ? (
            <details>
              <summary className="cursor-pointer text-primary underline underline-offset-2 phone:min-h-11 phone:content-center">
                {leftOut === 1 ? "Why 1 row is left out" : `Why ${leftOut} rows are left out`}
              </summary>
              <ul className="mt-2 list-disc pl-5">
                {[...reasons].map(([reason, total]) => (
                  <li key={reason}>
                    {reason}: {total}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {rows.length ? (
            <DataTable
              label="Rows in the file"
              rows={rows}
              rowKey={(row) => `${row.file}:${row.row}`}
              columns={[
                ...(several
                  ? [{ key: "file", header: "File", cell: (row: (typeof rows)[number]) => <span className="wrap-anywhere">{row.file}</span> }]
                  : []),
                { key: "row", header: "Row", cell: (row) => <span><span className="hidden phone:inline">Row </span>{row.row}</span> },
                {
                  key: "number",
                  header: "Permit number",
                  cell: (row) => <span className="font-mono wrap-anywhere">{row.permitNumber || "Missing"}</span>,
                },
                { key: "address", header: "Property address", cell: (row) => <span className="wrap-anywhere">{row.address || "Missing"}</span> },
                {
                  key: "result",
                  header: "Result",
                  cell: (row) => (
                    <div className="grid gap-1">
                      <StatusMark status={MARKS[row.outcome]} />
                      {row.problems.map((text) => (
                        <p key={text} className="text-xs text-muted-foreground wrap-anywhere">
                          {text}
                        </p>
                      ))}
                      {Object.keys(row.differences).length ? <CountyDifferences differences={row.differences} /> : null}
                    </div>
                  ),
                },
              ]}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
