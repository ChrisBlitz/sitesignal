"use client";

import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { FileDrop } from "@/components/file-drop";
import { FormField } from "@/components/form-field";
import { ErrorState, TableSkeleton } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { CSV_COLUMNS, MAX_CSV_BYTES, OPTIONAL_CSV_COLUMNS } from "@/lib/permits/csv";
import type { MarkStyle } from "@/lib/ui/statuses";
import { importPermits, previewImport, type ImportReport, type RowOutcome } from "./actions";

const MARKS: Record<RowOutcome, MarkStyle> = {
  ready: { label: "Will import", shape: "half", tone: "teal" },
  imported: { label: "Imported", shape: "solid", tone: "teal" },
  duplicate: { label: "Skipped: duplicate", shape: "dashed", tone: "neutral" },
  invalid: { label: "Skipped: needs fixing", shape: "hollow", tone: "error" },
  failed: { label: "Failed", shape: "solid", tone: "error" },
};

const TEMPLATE = `data:text/csv;charset=utf-8,${encodeURIComponent(`${[...CSV_COLUMNS, ...OPTIONAL_CSV_COLUMNS].join(",")}\r\n`)}`;
const plural = (count: number) => `${count} ${count === 1 ? "permit" : "permits"}`;
const subscribe = () => () => {};

type State =
  | { step: "choose"; error?: string }
  | { step: "preview" | "done"; report: Extract<ImportReport, { ok: true }>; text: string; fileName: string };

export function ImportForm() {
  const [state, setState] = useState<State>({ step: "choose" });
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

  const choose = (file: File | undefined) => {
    const request = ++latest.current;
    if (!file) return setState({ step: "choose" });
    if (file.size > MAX_CSV_BYTES) {
      return setState({ step: "choose", error: "That file is too large. Split it into files under 500 KB." });
    }
    setActivity("Checking the file");
    startTransition(async () => {
      try {
        const text = await file.text();
        const report = await previewImport(text);
        if (request !== latest.current) return;
        setState(
          report.ok ? { step: "preview", report, text, fileName: file.name } : { step: "choose", error: report.error },
        );
      } catch {
        if (request !== latest.current) return;
        setState({ step: "choose", error: "Couldn't check the file. Try again in a minute." });
      }
    });
  };

  const confirm = (text: string, fileName: string) => {
    setActivity("Importing");
    startTransition(async () => {
      try {
        const report = await importPermits(text, fileName);
        setState(report.ok ? { step: "done", report, text, fileName } : { step: "choose", error: report.error });
      } catch {
        // The answer was lost, so it's unknown whether the rows were saved.
        setState({
          step: "choose",
          error:
            "We couldn't confirm the import. Choose the file again: permits that were saved will show as duplicates.",
        });
      }
      setFileKey((key) => key + 1);
    });
  };

  const rows = state.step === "choose" ? [] : state.report.rows;
  const count = (...outcomes: RowOutcome[]) => rows.filter((r) => outcomes.includes(r.outcome)).length;
  const summary =
    state.step === "preview"
      ? `${count("ready")} will import, ${count("duplicate", "invalid")} will be skipped.`
      : `${count("imported")} imported, ${count("duplicate", "invalid")} skipped, ${count("failed")} failed.`;
  const problem = state.step === "done" && count("failed") > 0;

  return (
    <div className="grid gap-4">
      {state.step !== "done" ? (
        <div className="max-w-2xl">
          <FormField
            id="file"
            label="CSV file"
            hint={`Columns: ${CSV_COLUMNS.join(", ")}. Optional: ${OPTIONAL_CSV_COLUMNS.join(", ")}. Dates as YYYY-MM-DD. Up to 500 rows.`}
          >
            <FileDrop
              key={fileKey}
              id="file"
              action="Choose CSV file"
              accept=".csv,text/csv"
              disabled={!ready || busy}
              aria-describedby="file-message"
              onChange={(event) => choose(event.target.files?.[0])}
            />
          </FormField>
          <a
            href={TEMPLATE}
            download="permit-import-template.csv"
            className="mt-2 inline-flex text-primary underline underline-offset-2 phone:min-h-11 phone:items-center"
          >
            Download a blank template
          </a>
        </div>
      ) : null}

      {state.step === "choose" && state.error ? (
        <ErrorState title="Not imported">{state.error}</ErrorState>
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
            <p className="wrap-anywhere">File: {state.fileName}.</p>
            <p>{summary}</p>
            {state.report.ignoredColumns.length ? (
              <p className="text-muted-on-tint wrap-anywhere">
                Ignored columns: {state.report.ignoredColumns.join(", ")}.
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            {state.step === "preview" ? (
              <>
                <Button disabled={!count("ready")} onClick={() => confirm(state.text, state.fileName)}>
                  Import {plural(count("ready"))}
                </Button>
                <Button variant="outline" onClick={reset}>
                  Cancel
                </Button>
              </>
            ) : (
              <>
                <Button asChild>
                  <Link href="/admin/permits">View permits</Link>
                </Button>
                <Button variant="outline" onClick={reset}>
                  Import another file
                </Button>
              </>
            )}
          </div>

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
                  <div>
                    <StatusMark status={MARKS[row.outcome]} />
                    {row.problems.map((text) => (
                      <p key={text} className="text-xs text-muted-foreground wrap-anywhere">
                        {text}
                      </p>
                    ))}
                  </div>
                ),
              },
            ]}
          />
        </>
      ) : null}
    </div>
  );
}
