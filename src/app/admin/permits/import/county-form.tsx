"use client";

import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { ErrorState, TableSkeleton } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
const LOST =
  "We couldn't confirm the import. Choose the file again: permits that were saved will show as duplicates.";

type Report = Extract<CountyImportReport, { ok: true }>;
type State =
  | { step: "choose"; error?: string }
  | { step: "preview" | "done"; report: Report; file: File };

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

  const choose = (file: File | undefined) => {
    const request = ++latest.current;
    if (!file) return setState({ step: "choose" });
    // Checked here too, so an oversized file never leaves the browser.
    if (file.size > MAX_COUNTY_BYTES) return setState({ step: "choose", error: "That file is too large. The limit is 750 KB." });
    setActivity("Checking the file");
    startTransition(async () => {
      try {
        const report = await previewCountyImport(form(file));
        if (request !== latest.current) return;
        setState(report.ok ? { step: "preview", report, file } : { step: "choose", error: report.error });
      } catch {
        if (request !== latest.current) return;
        setState({ step: "choose", error: "Couldn't check the file. Try again in a minute." });
      }
    });
  };

  const confirm = (file: File) => {
    setActivity("Importing");
    startTransition(async () => {
      try {
        const report = await importCountyPermits(form(file));
        setState(report.ok ? { step: "done", report, file } : { step: "choose", error: report.error });
      } catch {
        setState({ step: "choose", error: LOST });
      }
      setFileKey((key) => key + 1);
    });
  };

  const rows =
    state.step === "choose"
      ? []
      : [...state.report.rows].sort((a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome) || a.row - b.row);
  const count = (...outcomes: CountyOutcome[]) => rows.filter((row) => outcomes.includes(row.outcome)).length;
  const leftOut = state.step === "choose" ? 0 : state.report.leftOut.reduce((sum, item) => sum + item.count, 0);
  const skipped = count("duplicate", "awaiting_review", "previously_removed", "invalid");
  const failed = count("failed");
  const changed = count("changed");
  const problem = state.step === "done" && failed > 0;
  // A change is saved for review even when there is nothing new to add.
  const saveable = count("ready") + changed;

  return (
    <div className="grid gap-4">
      {state.step !== "done" ? (
        <div className="grid max-w-2xl gap-4">
          <FormField id="source" label="County's link to this file" hint="Saved as each permit's source.">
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
          <FormField id="county-file" label="County report" hint="The county's .xlsx file, up to 750 KB.">
            <Input
              key={fileKey}
              id="county-file"
              type="file"
              accept=".xlsx"
              disabled={!ready || busy || !sourceUrl.trim()}
              aria-describedby="county-file-message"
              className="py-1.5 wrap-anywhere phone:py-2.5"
              onChange={(event) => choose(event.target.files?.[0])}
            />
          </FormField>
        </div>
      ) : null}

      {state.step === "choose" && state.error ? <ErrorState title="Not imported">{state.error}</ErrorState> : null}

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
            <p>
              {state.step === "preview"
                ? `${count("ready")} will import, ${changed} changed by the county, ${skipped} will be skipped, ${leftOut} left out.`
                : `${count("imported")} imported, ${changed} flagged for review, ${skipped} skipped, ${leftOut} left out, ${failed} failed.`}
            </p>
            {state.report.extraColumns.length ? (
              <p className="text-muted-on-tint wrap-anywhere">
                New columns, kept with each row: {state.report.extraColumns.join(", ")}.
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            {state.step === "preview" ? (
              <>
                <Button disabled={!saveable} onClick={() => confirm(state.file)}>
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
                  Import another file
                </Button>
              </>
            )}
          </div>

          {state.report.leftOut.length ? (
            <details>
              <summary className="cursor-pointer text-primary underline underline-offset-2 phone:min-h-11 phone:content-center">
                {leftOut === 1 ? "Why 1 row is left out" : `Why ${leftOut} rows are left out`}
              </summary>
              <ul className="mt-2 list-disc pl-5">
                {state.report.leftOut.map((item) => (
                  <li key={item.reason}>
                    {item.reason}: {item.count}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {rows.length ? (
            <DataTable
              label="Rows in the file"
              rows={rows}
              rowKey={(row) => String(row.row)}
              columns={[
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
