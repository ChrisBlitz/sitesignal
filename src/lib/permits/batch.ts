/**
 * Each county file is previewed against what is already saved, so a permit in two
 * of the chosen files looks new twice. This makes the preview say what importing
 * them one after another will do.
 */
export interface BatchRow {
  permitNumber: string;
  outcome: string;
  problems: string[];
  /** The same for two county rows that differ only in spacing. */
  fingerprint: string;
}

export function acrossFiles<Row extends BatchRow>(
  files: { name: string; rows: Row[] }[],
): (Omit<Row, "outcome"> & { outcome: Row["outcome"] | "duplicate" | "changed" | "awaiting_review"; file: string })[] {
  /** The first file to save each permit, and the row it saved. */
  const saved = new Map<string, { file: string; fingerprint: string }>();
  return files.flatMap(({ name, rows }) =>
    rows.map((row) => {
      const result = { ...row, file: name };
      if (row.outcome !== "ready" && row.outcome !== "changed") return result;
      const key = row.permitNumber.replace(/\s+/g, " ").trim().toLowerCase();
      const first = saved.get(key);
      if (!first || first.file === name) {
        saved.set(key, { file: name, fingerprint: row.fingerprint });
        return result;
      }
      if (first.fingerprint !== row.fingerprint) {
        return {
          ...result,
          outcome: "changed" as const,
          problems: [`${first.file} has a different row for this permit. This one is flagged for review.`],
        };
      }
      return row.outcome === "ready"
        ? { ...result, outcome: "duplicate" as const, problems: [`Also in ${first.file}. It is saved once.`] }
        : { ...result, outcome: "awaiting_review" as const, problems: [`Also in ${first.file}. It is flagged once.`] };
    }),
  );
}
