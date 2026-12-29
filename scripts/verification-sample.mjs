// Chooses the M27 verification sample from the M26 research files, the same way
// every time, and writes a private worksheet. It contacts nobody and reads
// nothing from the web. Keep the output out of the repository.
//
//   node scripts/verification-sample.mjs <permits.json> <research.json> <out.md>
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const SIZE = 20;
const RESEARCH_DATE = "2026-12-29";
const IDENTITY = ["identified", "ambiguous", "none"];
const USE = ["medical", "office"];

/** The strongest signal in the permit's own words says which use it is. */
export const permitUse = (permit) => (permit.signals?.[0]?.label.startsWith("Medical") ? "medical" : "office");

/**
 * Researched permits whose use is relevant, ordered by: how clear the business
 * is, then whether a published contact was found, medical before office, newest
 * issue month, permit number. Results of verification play no part.
 */
export function chooseSample(permits, research, size = SIZE) {
  return permits
    .filter((p) => research[p.number] && p.class === "relevant")
    .map((p) => ({ permit: p, research: research[p.number] }))
    .sort(
      (a, b) =>
        IDENTITY.indexOf(a.research.identity) - IDENTITY.indexOf(b.research.identity) ||
        Number(b.research.contact) - Number(a.research.contact) ||
        USE.indexOf(permitUse(a.permit)) - USE.indexOf(permitUse(b.permit)) ||
        String(b.permit.month).localeCompare(String(a.permit.month)) ||
        a.permit.number.localeCompare(b.permit.number),
    )
    .slice(0, size);
}

const REASON = {
  identified: "Relevant use, and research pointed to one business",
  ambiguous: "Relevant use, but research left the business or location uncertain",
  none: "Relevant use, with no business found. Kept so the sample isn't only the easy ones",
};

const section = ({ permit: p, research: r, extra = {} }, i) => `## ${i + 1}. ${p.number}

| | |
|---|---|
| Permit number | ${p.number} |
| Issued (month) | ${p.month} |
| Use | ${permitUse(p)} |
| Address | ${p.address}, ${p.city} |
| Permit type | ${p.type} |
| Original description | ${String(p.description).replace(/\s+/g, " ").replaceAll("|", "/")} |
| Business name | ${extra.name ?? "See research note"} |
| Other names | ${extra.otherNames ?? "Not recorded"} |
| Website | ${extra.website ?? "Not recorded"} |
| Published phone | ${extra.phone ?? "Not recorded"} |
| Published email | ${extra.email ?? "Not recorded"} |
| Source | ${r.source || "None"} |
| Research note | ${String(r.note || "None").replaceAll("|", "/")} |
| Research date | ${RESEARCH_DATE} (${r.pass}) |
| Identity confidence | ${r.identity}, unverified |
| Qualification status | Not qualified |
| Why included | ${REASON[r.identity]} |

To record (in Verification, after a real person answers):

- [ ] Business name they trade under: ______
- [ ] Street address: ______
- [ ] Suite or unit: ______
- [ ] Do they occupy it now, or from when: ______
- [ ] Right contact for cleaning, and the role to ask for: ______
- [ ] Do they arrange their own cleaning: ______
- Who answered (role), how, and the date: ______
`;

export function worksheet(sample) {
  const count = (identity) => sample.filter((s) => s.research.identity === identity).length;
  return `# M27 verification sample (private: do not commit or share)

${sample.length} permits: ${count("identified")} identified, ${count("ambiguous")} ambiguous, ${count("none")} with no business found.
Nothing below has been verified. Published numbers came from search-result summaries; the pages were not opened.

Permit numbers to paste into Verification > Add permits:

${sample.map((s) => s.permit.number).join("\n")}

Before calling: say who you are and why, take "no" as final, and don't say anyone is authorised to speak for a business.
A voicemail, automated reply or website doesn't confirm anything.

${sample.map(section).join("\n")}`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [permitsFile, researchFile, out, extrasFile] = process.argv.slice(2);
  if (!out) {
    console.error("Usage: node scripts/verification-sample.mjs <permits.json> <research.json> <out.md> [extras.json]");
    process.exit(1);
  }
  const read = (file) => JSON.parse(readFileSync(file, "utf8"));
  const extras = extrasFile ? read(extrasFile) : {};
  const sample = chooseSample(read(permitsFile), read(researchFile)).map((s) => ({
    ...s,
    extra: extras[s.permit.number],
  }));
  writeFileSync(out, worksheet(sample));
  console.log(`Wrote ${sample.length} candidates to ${out}`);
}
