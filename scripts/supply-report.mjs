/**
 * Monthly permit supply from the county's Excel reports, using the app's own
 * import rules and classifier. Reads files only; touches no database or network.
 *
 *   node scripts/supply-report.mjs <folder of .xlsx> [--list out.json] [--research notes.json]
 *
 * The research file is kept outside the repository. It maps a permit number to
 * {"identity": "identified"|"ambiguous"|"none", "contact": true|false,
 * "verified": true|false, "qualified": true|false}. A permit it doesn't name is
 * unresearched, never assumed either way.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const src = resolve(import.meta.dirname, "../src");
registerHooks({
  resolve(specifier, context, next) {
    const local = specifier.startsWith("@/")
      ? pathToFileURL(join(src, specifier.slice(2))).href
      : /^\.\.?\//.test(specifier) && context.parentURL?.startsWith(pathToFileURL(src).href)
        ? new URL(specifier, context.parentURL).href
        : null;
    return next(local && !local.endsWith(".ts") ? `${local}.ts` : specifier, context);
  },
});
const { readCountyReport } = await import("../src/lib/permits/county.ts");
const { classifyPermit, PERMIT_CLASSES } = await import("../src/lib/permits/classify.ts");

const [folder, ...options] = process.argv.slice(2);
const option = (name) => (options.includes(name) ? options[options.indexOf(name) + 1] : null);
if (!folder) throw new Error("Give the folder holding the county's .xlsx reports.");

const authority = { id: "00000000-0000-4000-8000-000000000001", countyId: "00000000-0000-4000-8000-000000000002" };
/** Street and unit, however the unit is written. */
const locationKey = (address, city) =>
  `${address} ${city}`.toLowerCase().replace(/\b(suite|ste\.?|unit)\b\s*:?|#/g, " unit ").replace(/[^a-z0-9]+/g, " ").trim();

const research = option("--research") ? JSON.parse(readFileSync(option("--research"), "utf8")) : {};
const seen = new Map(); // permit number to permit
const files = [];
for (const name of readdirSync(folder).filter((f) => f.endsWith(".xlsx")).sort()) {
  const read = await readCountyReport(readFileSync(join(folder, name)), authority, "https://www.loudoun.gov/1164/Issued-Building-Permit-Reports");
  if (!read.ok) throw new Error(`${name}: ${read.error}`);
  const kinds = { import: 0, left_out: 0, invalid: 0, repeat: 0 };
  const reasons = {};
  let again = 0;
  for (const row of read.rows) {
    kinds[row.kind] += 1;
    if (row.reason) reasons[row.reason.split(":")[0]] = (reasons[row.reason.split(":")[0]] ?? 0) + 1;
    if (row.kind !== "import") continue;
    const key = row.permitNumber.toLowerCase();
    if (seen.has(key)) { again += 1; continue; }
    const c = row.compare;
    seen.set(key, {
      number: row.permitNumber, month: c.issue_date.slice(0, 7), location: locationKey(c.address, c.city),
      address: c.address, city: c.city, type: c.project_type, applicant: c.applicant, description: c.description,
      ...classifyPermit({
        projectType: c.project_type, address: c.address, description: c.description,
        structureType: row.record["Structure Type"], squareFeet: row.record["Permit Square Feet"],
      }),
    });
  }
  files.push({ name, rows: read.rows.length, ...kinds, heldAlready: again, reasons });
}

const permits = [...seen.values()];
const classes = Object.keys(PERMIT_CLASSES);
const rank = (p) => classes.indexOf(p.class);
// One location counts once: in the month it first appears as a candidate, under its best class.
const locations = new Map();
for (const p of permits.toSorted((a, b) => a.month.localeCompare(b.month) || rank(a) - rank(b))) {
  const held = locations.get(p.location);
  if (!held) locations.set(p.location, { month: p.month, class: p.class, exclusion: p.exclusion, permits: 1 });
  else {
    held.permits += 1;
    if (held.class === "excluded" && p.class !== "excluded") Object.assign(held, { month: p.month, class: p.class, exclusion: p.exclusion });
    else if (rank(p) < classes.indexOf(held.class)) held.class = p.class;
  }
}
const count = (list, key) => list.reduce((all, item) => ({ ...all, [key(item)]: (all[key(item)] ?? 0) + 1 }), {});
const months = [...new Set(permits.map((p) => p.month))].sort();
const table = months.map((month) => {
  const mine = permits.filter((p) => p.month === month);
  const places = [...locations.values()].filter((l) => l.month === month);
  const byClass = (list) => Object.fromEntries(classes.map((c) => [c, list.filter((i) => i.class === c).length]));
  return {
    month, permits: mine.length, ...byClass(mine),
    newLocations: places.length, newCandidates: places.filter((l) => l.class !== "excluded").length,
    newRelevant: places.filter((l) => l.class === "relevant").length,
  };
});
console.log("Files");
console.table(files.map((f) => Object.fromEntries(Object.entries(f).filter(([key]) => key !== "reasons"))));
console.log("Left out, all files:", files.reduce((all, f) => { for (const [k, v] of Object.entries(f.reasons)) all[k] = (all[k] ?? 0) + v; return all; }, {}));
console.log("Permits held once each, by issue month. Locations count in the month first seen.");
console.table(table);
console.log("Totals:", { permits: permits.length, locations: locations.size, ...count(permits, (p) => p.class) });
console.log("Exclusions:", count(permits.filter((p) => p.exclusion), (p) => p.exclusion));
// Research is counted by location, in the month the location first appears.
const notes = new Map();
for (const permit of permits) {
  const note = research[permit.number];
  if (note) notes.set(permit.location, note);
}
const researched = (month) =>
  [...locations].filter(([, l]) => l.month === month && l.class !== "excluded").map(([key]) => notes.get(key)).filter(Boolean);
console.log("Research by location. Anything not listed as researched is unknown.");
console.table(
  months.map((month) => {
    const mine = researched(month);
    const tally = (test) => mine.filter(test).length;
    const candidates = table.find((row) => row.month === month).newCandidates;
    return {
      month, candidates, researched: mine.length, unresearched: candidates - mine.length,
      identified: tally((n) => n.identity === "identified"), ambiguous: tally((n) => n.identity === "ambiguous"),
      notFound: tally((n) => n.identity === "none"), publishedContact: tally((n) => n.contact),
      verified: tally((n) => n.verified), qualified: tally((n) => n.qualified),
    };
  }),
);
const spread = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return {
    average: +(sorted.reduce((a, b) => a + b, 0) / sorted.length).toFixed(1),
    median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
    worst: sorted[0], best: sorted.at(-1),
  };
};
console.log("New locations a month whose permit names a served use:", spread(table.map((row) => row.newRelevant)));
console.log("New candidate locations a month:", spread(table.map((row) => row.newCandidates)));
if (option("--list")) writeFileSync(option("--list"), JSON.stringify(permits, null, 1));
