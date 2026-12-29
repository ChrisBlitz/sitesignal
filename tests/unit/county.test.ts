import { describe, expect, it } from "vitest";
import { COUNTY_COLUMNS, readCountyReport } from "@/lib/permits/county";
import { MAX_COUNTY_BYTES } from "@/lib/permits/limits";
import { countyReport, countyRow, xlsx, zip } from "../helpers/xlsx";

const authority = { id: "8f9a2c1e-8b4d-4c3a-9a57-1d2e3f4a5b6c", countyId: "6f9a2c1e-8b4d-4c3a-9a57-1d2e3f4a5b6c" };
const SOURCE = "https://records.example.com/report";
const read = (file: Buffer) => readCountyReport(file, authority, SOURCE);

async function rows(...input: ReturnType<typeof countyRow>[]) {
  const result = await read(countyReport(...input));
  if (!result.ok) throw new Error(result.error);
  return result.rows;
}

describe("reading a county row", () => {
  it("maps the county's columns to a permit and keeps the row as written", async () => {
    const [row] = await rows(countyRow("BLDC-1"));
    expect(row).toMatchObject({ row: 2, kind: "import", permitNumber: "BLDC-1", problems: [] });
    expect(row.compare).toEqual({
      address: "18 BELFRY COMMONS Unit: 101",
      city: "Ashburn",
      project_type: "tenant_improvement",
      issue_date: "2026-01-06",
      applicant: "Invented Builders LLC, Pat Example",
      description: "Automated test record.",
    });
    expect(Object.keys(row.record)).toEqual([...COUNTY_COLUMNS]);
    expect(row.record["Parcel Number"]).toBe("000000000001");
    expect(row.record["Permit Issue Date"]).toBe("46028");
    expect(row.record.Address).toBe("18 BELFRY COMMONS Unit: 101\nASHBURN, VA 20147");
  });

  it("keeps one line break where the county's file encodes it twice over", async () => {
    const [row] = await rows(countyRow("BLDC-1", { Address: "1 TEST WAY\r\r\nLEESBURG, VA 20175" }));
    expect(row.record.Address).toBe("1 TEST WAY\nLEESBURG, VA 20175");
    expect(row.compare).toMatchObject({ address: "1 TEST WAY", city: "Leesburg" });
  });

  it.each([
    ["Tenant Fit-Up", "tenant_improvement"],
    ["Alteration", "interior_alteration"],
    ["Change of Use", "change_of_use"],
    ["Occupancy Only", "occupancy_only"],
    ["New Construction", "new_construction"],
  ])("imports %s as %s", async (workClass, type) => {
    const [row] = await rows(countyRow("BLDC-1", { "Permit Work Class": workClass }));
    expect(row).toMatchObject({ kind: "import", compare: { project_type: type } });
  });

  it.each([
    [{ "Permit Type": "Building (Residential)" }, "Not a commercial building permit"],
    [{ "Permit Work Class": "Repair" }, "Work class: Repair"],
    [{ "Permit Work Class": "toString" }, "Work class: toString"],
    [{ "Structure Type": "Data Center" }, "Structure type: Data Center"],
    [{ "Structure Type": "Multi-Family Stacked" }, "Structure type: Multi-Family Stacked"],
    [{ "Permit Status": "In Review" }, "Permit status: In Review"],
  ])("leaves out %o", async (changes, reason) => {
    const [row] = await rows(countyRow("BLDC-1", changes));
    expect(row).toMatchObject({ kind: "left_out", reason });
  });

  it.each([
    [{ "Permit Number": "" }, "Enter the permit number."],
    [{ Address: "" }, "Enter the property address."],
    [{ Address: "1 NOWHERE ST" }, "The address doesn't end in a city and VA."],
    [{ "Permit Issue Date": "" }, "Enter the issue date."],
    [{ "Permit Issue Date": 80000 }, "The issue date can't be in the future."],
    [{ "Permit Description": "" }, "Enter the permit's description."],
  ])("reports a malformed row %o without failing the file", async (changes, problem) => {
    const [bad, good] = await rows(countyRow("BLDC-1", changes), countyRow("BLDC-2"));
    expect(bad.kind).toBe("invalid");
    expect(bad.problems).toContain(problem);
    expect(good.kind).toBe("import");
  });

  it("takes identical repeated rows once and trusts neither of two that differ", async () => {
    const [first, again, one, other] = await rows(
      countyRow("BLDC-1"),
      countyRow("BLDC-1"),
      countyRow("BLDC-2"),
      countyRow("BLDC-2", { "Permit Description": "Something else." }),
    );
    expect([first.kind, again.kind]).toEqual(["import", "repeat"]);
    expect([one.kind, other.kind]).toEqual(["invalid", "invalid"]);
    expect(one.problems[0]).toContain("row 5 with different details");
  });
});

describe("refusing a file", () => {
  const error = async (file: Buffer) => {
    const result = await read(file);
    return result.ok ? "" : result.error;
  };

  it.each([
    ["plain text", Buffer.from("Permit Number,Address\n1,2")],
    ["nothing", Buffer.alloc(0)],
    ["a zip that isn't a workbook", zip({ "readme.txt": "hello" })],
    ["a cut off workbook", countyReport(countyRow("BLDC-1")).subarray(0, 400)],
  ])("refuses %s", async (_, file) => {
    expect(await error(file)).toContain("isn't a readable Excel file");
  });

  it("names the missing columns", async () => {
    expect(await error(xlsx([["Permit Number", "Address"], ["1", "2"]]))).toContain("Permit Issue Date");
  });

  it("refuses a repeated column", async () => {
    expect(await error(xlsx([[...COUNTY_COLUMNS, "Address"], COUNTY_COLUMNS.map(() => "x")]))).toContain(
      "Columns appear twice: Address",
    );
  });

  it("refuses headings with no rows", async () => {
    expect(await error(xlsx([[...COUNTY_COLUMNS]]))).toContain("no rows");
  });

  it("refuses a file over the size limit", async () => {
    expect(await error(Buffer.alloc(MAX_COUNTY_BYTES + 1))).toContain("too large");
  });

  it("refuses a file that says it unpacks to something huge", async () => {
    const file = countyReport(countyRow("BLDC-1"));
    const directory = file.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    file.writeUInt32LE(500_000_000, directory + 24);
    expect(await error(file)).toContain("unpacks to far more");
  });

  it("refuses a cell far longer than any county value", async () => {
    expect(await error(countyReport(countyRow("BLDC-1", { "Permit Description": "a".repeat(10_001) })))).toContain(
      "A cell holds more",
    );
  });
});
