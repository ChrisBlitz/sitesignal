/*
 * Builds small spreadsheets for tests, so no real county file, with its real
 * names, is kept in the repository. Every value here is made up.
 */
import { crc32 } from "node:zlib";
import { COUNTY_COLUMNS } from "@/lib/permits/county";

/** A zip with its files stored, not compressed. */
export function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const path = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(path.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(path.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, path, data);
    directory.push(central, path);
    offset += 30 + path.length + data.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, index, end]);
}

const escape = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\r", "_x000D_");

const columnName = (index: number) => String.fromCharCode(65 + index);

/** A one-sheet workbook. A number becomes a numeric cell, a string a text cell. */
export function xlsx(rows: (string | number)[][]): Buffer {
  const sheet = rows
    .map((cells, r) => {
      const xml = cells
        .map((value, c) => {
          const at = `${columnName(c)}${r + 1}`;
          if (value === "") return "";
          return typeof value === "number"
            ? `<c r="${at}"><v>${value}</v></c>`
            : `<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${xml}</row>`;
    })
    .join("");
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const relations = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageRelations = "http://schemas.openxmlformats.org/package/2006/relationships";
  return zip({
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${relations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${main}" xmlns:r="${relations}"><sheets><sheet name="Permits" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${relations}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${main}"><sheetData>${sheet}</sheetData></worksheet>`,
  });
}

type Column = (typeof COUNTY_COLUMNS)[number];

/** A commercial tenant fit-up, with anything changed by heading. */
export const countyRow = (number: string, changes: Partial<Record<Column, string | number>> = {}) => ({
  "Permit Number": number,
  "Permit Issue Date": 46028,
  Address: "18 BELFRY COMMONS Unit: 101\r\nASHBURN, VA 20147",
  "Parcel Number": "000000000001",
  Subdivision: "TEST SUBDIVISION",
  "Permit Type": "Building (Commercial)",
  "Permit Work Class": "Tenant Fit-Up",
  "Permit Description": "Automated test record.",
  "Permit Status": "Issued",
  "Permit Square Feet": 1200,
  "Structure Type": "Other - Public (Commercial)",
  "Estimated Construction Cost": 5000,
  "Contact Type": "Applicant",
  "Contact Company Name": "Invented Builders LLC",
  "Contact First Name": "Pat",
  "Contact Last Name": "Example",
  ...changes,
});

export const countyReport = (...rows: ReturnType<typeof countyRow>[]) =>
  xlsx([[...COUNTY_COLUMNS], ...rows.map((row) => COUNTY_COLUMNS.map((column) => row[column]))]);
