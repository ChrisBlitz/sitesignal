import { describe, expect, it } from "vitest";
import { CSV_COLUMNS, MAX_CSV_BYTES, readPermitCsv } from "@/lib/permits/csv";

const counties = [
  { id: "6f9a2c1e-8b4d-4c3a-9a57-1d2e3f4a5b6c", name: "Loudoun" },
  { id: "7f9a2c1e-8b4d-4c3a-9a57-1d2e3f4a5b6c", name: "Fairfax" },
];

const good = {
  permit_number: "SMP-1",
  address: "1 Test Way",
  city: "Sterling",
  county: "Loudoun",
  project_type: "Tenant improvement",
  issue_date: "2026-01-24",
  issuing_authority: "Test authority",
  source_url: "https://records.example.com/1",
  description: "Build-out.",
};

const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
const line = (change: Partial<typeof good> = {}) =>
  CSV_COLUMNS.map((column) => quote({ ...good, ...change }[column])).join(",");
const csv = (...lines: string[]) => [CSV_COLUMNS.join(","), ...lines].join("\r\n");

function read(text: string) {
  const result = readPermitCsv(text, counties);
  if (!result.ok) throw new Error(result.error);
  return result;
}
const problems = (change: Partial<typeof good>) => read(csv(line(change))).rows[0].problems;
const fileError = (text: string) => {
  const result = readPermitCsv(text, counties);
  return result.ok ? null : result.error;
};

describe("reading rows", () => {
  it("accepts a complete row", () => {
    const [row] = read(csv(line())).rows;
    expect(row).toMatchObject({ row: 2, problems: [] });
    expect(row.permit).toMatchObject({
      countyId: counties[0].id,
      projectType: "tenant_improvement",
      applicant: "",
    });
  });

  it("handles a BOM, quotes, commas and line breaks inside values", () => {
    const description = 'Two rooms, one "lab"\nand reception.';
    const [row] = read(`\uFEFF${csv(line({ description }))}\r\n`).rows;
    expect(row.permit?.description).toBe(description);
  });

  it("finds columns by name, in any order and any capitals, and names the extra ones", () => {
    const columns = [...CSV_COLUMNS].reverse();
    const text = `${[...columns, "applicant"].join(",").toUpperCase()}\n${columns.map((c) => quote(good[c])).join(",")},Someone`;
    const result = read(text);
    expect(result.rows[0].problems).toEqual([]);
    expect(result.rows[0].permit?.applicant).toBe("");
    expect(result.ignoredColumns).toEqual(["applicant"]);
  });

  it.each([
    "tenant_improvement",
    "TENANT IMPROVEMENT",
  ])("accepts the project type %s", (project_type) => {
    expect(problems({ project_type })).toEqual([]);
  });

  it("accepts 'Loudoun County'", () => {
    expect(problems({ county: "loudoun county" })).toEqual([]);
  });

  it.each(CSV_COLUMNS)("explains a missing %s", (column) => {
    expect(problems({ [column]: " " })).toEqual([`Missing ${column}.`]);
  });

  it.each<[Partial<typeof good>, string]>([
    [{ project_type: "Demolition" }, 'Unknown project type "Demolition".'],
    [{ county: "Arlington" }, 'Unknown county "Arlington".'],
    [{ issue_date: "1/24/2026" }, "Write the issue date as YYYY-MM-DD."],
    [{ issue_date: "2026-02-30" }, "That issue date doesn't exist."],
    [{ issue_date: "2999-01-01" }, "The issue date can't be in the future."],
    [{ source_url: "javascript:alert(1)" }, "Enter a web address that starts with https://"],
  ])("explains %o", (change, expected) => {
    expect(problems(change)).toEqual([expected]);
  });

  it("lists every problem in a row", () => {
    expect(problems({ city: "", project_type: "Demolition" })).toHaveLength(2);
  });

  it("flags a row an unquoted comma has shifted", () => {
    const shifted = line().replace('"1 Test Way"', "1 Test Way, Suite 2");
    expect(read(csv(shifted)).rows[0].problems[0]).toMatch(/10 values for 9 columns/);
  });

  it("flags a repeat within the file, whatever the capitals or spaces", () => {
    const rows = read(
      csv(
        line(),
        line({ permit_number: " smp-1 ", issuing_authority: "TEST  AUTHORITY" }),
        line({ issuing_authority: "Another authority" }),
      ),
    ).rows;
    expect(rows.map((row) => row.problems)).toEqual([[], ["Same permit as row 2."], []]);
    expect(rows.map((row) => Boolean(row.repeat))).toEqual([false, true, false]);
  });

  it("doesn't treat an invalid row as the first of a pair", () => {
    const rows = read(csv(line({ city: "" }), line())).rows;
    expect(rows[1].problems).toEqual([]);
  });

  it("skips blank rows but keeps spreadsheet row numbers", () => {
    const rows = read(csv(line(), "", ",,,,,,,,", line({ permit_number: "SMP-2" }))).rows;
    expect(rows.map((row) => row.row)).toEqual([2, 5]);
  });
});

describe("refusing a file", () => {
  it.each<[string, string, RegExp]>([
    ["that is empty", "", /Missing columns/],
    ["without a required column", "permit_number,address\n1,2", /city, county/],
    ["with a column twice", `${CSV_COLUMNS.join(",")},city\n`, /appear twice: city/],
    ["with only a header", CSV_COLUMNS.join(","), /no rows/],
    ["with an unclosed quote", csv('"SMP-1,1 Test Way'), /quotation mark/],
    ["that is binary", "PK\u0003\u0004\0\0", /readable text/],
    ["that is not UTF-8", csv(line({ address: "1 Caf\uFFFD Way" })), /UTF-8/],
    ["that is too large", "x".repeat(MAX_CSV_BYTES + 1), /too large/],
  ])("%s", (_label, text, message) => {
    expect(fileError(text)).toMatch(message);
  });

  it("with more than 500 rows", () => {
    const many = Array.from({ length: 501 }, (_, i) => `SMP-${i},a,b,c,d,e,f,g,h`);
    expect(fileError(csv(...many))).toMatch(/501 rows/);
  });
});
