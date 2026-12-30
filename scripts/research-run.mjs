/**
 * Automated business research: downloads the public datasets, keeps the listings
 * at your permits' addresses, and researches every candidate permit.
 *
 *   pnpm research:run                 download, load and research
 *   pnpm research:run --skip-download use the files downloaded last time
 *   pnpm research:run --force         accept a source that has shrunk sharply
 *   pnpm research:run --remote        allow a database that is not on this machine
 *
 * It reads Overture Maps, the NPPES registry and Loudoun County's published
 * business accounts, and nothing else. With RESEARCH_WEBSITES=1 it also reads
 * the home and contact pages of the businesses those name at permit addresses. It confirms no
 * business, verifies no contact, qualifies no lead and contacts nobody.
 */
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { createClient } from "@supabase/supabase-js";
import "./lib/typescript.mjs";

const root = resolve(import.meta.dirname, "..");
const { loadPermits, nearPermits, runResearch } = await import("../src/lib/enrichment/pipeline.ts");
const { overtureListing, nppesListings } = await import("../src/lib/enrichment/sources.ts");
const { accountListings, accountsFromLines, asOfDay, COUNTY_LISTS } = await import("../src/lib/enrichment/county-accounts.ts");
const { checkSite, targetsFrom } = await import("../src/lib/enrichment/website.ts");

const flags = new Set(process.argv.slice(2));
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
if (!url || !secretKey) fail("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url) && !flags.has("--remote")) {
  fail("That database is not on this machine. Add --remote to write to it.");
}
const supabase = createClient(url, secretKey, { auth: { persistSession: false } });

// Loudoun County only. Another county is added on purpose, never automatically.
const BBOX = [-77.97, 38.84, -77.32, 39.33];
const ZIPS = "20105 20117 20129 20132 20135 20141 20147 20148 20152 20158 20164 20165 20166 20175 20176 20180 20197".split(" ");

const cache = resolve(process.env.RESEARCH_CACHE || join(root, ".research"));
mkdirSync(cache, { recursive: true });
const files = {
  overture: join(cache, "overture.geojsonl"),
  nppes: join(cache, "nppes.json"),
  loudoun: join(cache, "loudoun-business.json"),
  website: join(cache, "websites.json"),
};
/** Off unless asked for: see docs/source-permissions.md. */
const WEBSITES = process.env.RESEARCH_WEBSITES === "1";
const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/**
 * Overture publishes Parquet files on public storage. DuckDB reads just the
 * rows inside the county's bounding box. The file is written beside the last one
 * and renamed, so a failed download never replaces a good one.
 */
async function downloadOverture() {
  const catalog = await fetch("https://stac.overturemaps.org/catalog.json", { signal: AbortSignal.timeout(30_000) });
  const release = catalog.ok ? (await catalog.json()).latest : null;
  // It goes into a query, so only the expected shape is accepted.
  if (!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(release ?? "")) throw new Error("Could not read Overture's latest release");
  const { DuckDBInstance } = await import("@duckdb/node-api");
  const db = await (await DuckDBInstance.create(":memory:")).connect();
  const part = `${files.overture}.part`;
  const [west, south, east, north] = BBOX;
  try {
    await db.run("INSTALL httpfs; LOAD httpfs; SET s3_region = 'us-west-2';");
    await db.run(`COPY (
      SELECT id, operating_status, names, addresses, phones, websites, emails, taxonomy, sources
        FROM read_parquet('s3://overturemaps-us-west-2/release/${release}/theme=places/type=place/*', hive_partitioning = 1)
       WHERE bbox.xmin >= ${west} AND bbox.xmax <= ${east} AND bbox.ymin >= ${south} AND bbox.ymax <= ${north}
    ) TO '${part.replaceAll("'", "''")}' (FORMAT json)`);
  } finally {
    db.closeSync();
  }
  if (!statSync(part).size) throw new Error("Overture returned nothing");
  renameSync(part, files.overture);
  writeFileSync(`${files.overture}.release`, release);
}

/** One request a second. The API returns at most 200 a page and stops paging after 1,200. */
async function downloadNppes() {
  const found = new Map();
  for (const zip of ZIPS) {
    for (let skip = 0; skip <= 1000; skip += 200) {
      const query = new URLSearchParams({
        version: "2.1", enumeration_type: "NPI-2", postal_code: zip, address_purpose: "LOCATION",
        limit: "200", skip: String(skip),
      });
      const response = await fetch(`https://npiregistry.cms.hhs.gov/api/?${query}`, {
        headers: { "User-Agent": "research-client" },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`NPPES answered ${response.status}`);
      const body = await response.json();
      if (!Array.isArray(body.results)) throw new Error("NPPES answered in an unexpected form");
      for (const item of body.results) {
        // The person who answers for the organisation is never kept.
        const basic = Object.fromEntries(Object.entries(item.basic ?? {}).filter(([key]) => !key.startsWith("authorized_official")));
        found.set(item.number, { number: item.number, basic, addresses: item.addresses, practiceLocations: item.practiceLocations, taxonomies: item.taxonomies });
      }
      await new Promise((done) => setTimeout(done, 1000));
      if (body.results.length < 200) break;
      if (skip === 1000) throw new Error(`NPPES has more organisations in ${zip} than its API will page through`);
    }
  }
  writeFileSync(`${files.nppes}.part`, JSON.stringify([...found.values()]));
  renameSync(`${files.nppes}.part`, files.nppes);
}

/**
 * The county's two business lists, as published PDFs. Its robots.txt allows
 * these files and asks for ten seconds between requests.
 */
async function downloadLoudoun() {
  const { getDocument, VerbosityLevel } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const read = {};
  for (const [key, list] of Object.entries(COUNTY_LISTS)) {
    if (key !== "active") await new Promise((done) => setTimeout(done, 10_000));
    const response = await fetch(list.url, { headers: { "User-Agent": "research-client" }, signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`The county answered ${response.status} for its ${key} business list`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 30_000_000) throw new Error("The county's business list is far larger than expected");
    const pdf = await getDocument({ data: bytes, verbosity: VerbosityLevel.ERRORS }).promise;
    const accounts = [];
    let first = "";
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const lines = (await (await pdf.getPage(number)).getTextContent()).items.map((item) => item.str ?? "");
      if (number === 1) first = lines.join(" ");
      accounts.push(...accountsFromLines(lines));
    }
    await pdf.loadingTask.destroy();
    // The same link could one day hold a different document.
    if (!first.replace(/\s+/g, " ").includes(list.title) || !accounts.length) {
      throw new Error(`The county's ${key} business list has changed form`);
    }
    read[key] = accounts;
    read[`${key}AsOf`] = asOfDay(first);
  }
  writeFileSync(`${files.loudoun}.part`, JSON.stringify(read));
  renameSync(`${files.loudoun}.part`, files.loudoun);
}

function readLoudoun() {
  const data = JSON.parse(readFileSync(files.loudoun, "utf8"));
  const release = data.activeAsOf ?? day(files.loudoun);
  const listings = accountListings(data.active, data.new, { release, retrievedOn: day(files.loudoun) });
  if (!listings.length) throw new Error("No usable county business accounts");
  return { release, license: "Loudoun County published list", raw: data.active.length, listings };
}

/** The websites of businesses the other sources place at permits, one at a time. */
async function downloadWebsites() {
  const targets = targetsFrom(others, permits, Number(process.env.RESEARCH_WEBSITE_LIMIT) || 250);
  const found = [];
  let unread = 0;
  for (const target of targets) {
    try {
      const listing = await checkSite(target, new Date().toISOString().slice(0, 10));
      if (listing) found.push(listing);
    } catch {
      unread += 1;
    }
    await new Promise((done) => setTimeout(done, 1_000));
  }
  console.log(`websites: ${targets.length} tried, ${found.length} state the address, ${unread} could not be read.`);
  writeFileSync(`${files.website}.part`, JSON.stringify({ tried: targets.length, found }));
  renameSync(`${files.website}.part`, files.website);
}

function readWebsites() {
  const { tried, found } = JSON.parse(readFileSync(files.website, "utf8"));
  return { release: day(files.website), license: "Each business’s own website", raw: tried, listings: found };
}

const day = (file) => statSync(file).mtime.toISOString().slice(0, 10);

async function readOverture() {
  const release = readFileSync(`${files.overture}.release`, "utf8").trim();
  const read = { release, retrievedOn: day(files.overture) };
  const listings = [];
  let raw = 0;
  for await (const line of createInterface({ input: createReadStream(files.overture), crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    raw += 1;
    const listing = overtureListing(JSON.parse(line), read);
    if (listing) listings.push(listing);
  }
  if (!listings.length) throw new Error("No usable Overture records: has the format changed?");
  return { release, license: "CDLA Permissive 2.0, Apache 2.0 or CC0 1.0, by record", raw, listings };
}

function readNppes() {
  const items = JSON.parse(readFileSync(files.nppes, "utf8"));
  const read = { release: day(files.nppes), retrievedOn: day(files.nppes) };
  const listings = items.flatMap((item) => nppesListings(item, read));
  if (!listings.length) throw new Error("No usable NPPES records: has the format changed?");
  return { release: read.release, license: "US federal public data", raw: items.length, listings };
}

const permits = await loadPermits(supabase);
if (!permits.length) fail("No permits are held. Import the county reports first.");

const errors = [];
const counts = {};
const sources = {
  overture: [downloadOverture, readOverture],
  nppes: [downloadNppes, readNppes],
  loudoun: [downloadLoudoun, readLoudoun],
  // Last: it reads the sites the others found.
  ...(WEBSITES ? { website: [downloadWebsites, readWebsites] } : {}),
};
const others = [];
for (const [provider, [download, read]] of Object.entries(sources)) {
  try {
    if (!flags.has("--skip-download") || !existsSync(files[provider])) {
      console.log(`Downloading ${provider}…`);
      await download();
    }
    const { release, license, raw, listings } = await read();
    const kept = nearPermits(listings, permits);
    others.push(...kept);
    // The same facts give the same checksum, whatever day they were read.
    const checksum = createHash("sha256")
      .update(JSON.stringify(kept.toSorted((a, b) => a.recordId.localeCompare(b.recordId)), (key, value) => (key === "release" || key === "retrievedOn" ? undefined : value)))
      .digest("hex");
    const { data, error } = await supabase.rpc("load_source_snapshot", {
      p_provider: provider, p_release: release, p_license: license, p_checksum: checksum,
      p_raw_count: raw, p_rows: kept, p_force: flags.has("--force"),
    });
    if (error) throw new Error(error.message);
    if (data.status === "shrunk") {
      throw new Error(`Only ${data.now} records, down from ${data.was}. The earlier listings are still used; --force accepts this.`);
    }
    counts[`${provider}Read`] = raw;
    counts[`${provider}Kept`] = data.count;
    console.log(`${provider}: ${raw} records read, ${data.count} at permit addresses (${data.status}).`);
  } catch (error) {
    // The other source and the listings already held are still used.
    errors.push(`${provider}: ${error.message}`.slice(0, 500));
    console.error(`${provider} was not loaded: ${error.message}`);
  }
}

const done = await runResearch(supabase, { today, errors, counts });
console.log(
  `Researched ${done.permits} permits: ${done.written} findings written, ${done.unchanged} unchanged, ` +
    `${done.proposed} businesses proposed, ${done.failed} failed.`,
);
console.log("See Admin → Auto research.");
if (errors.length || done.failed) process.exitCode = 1;
