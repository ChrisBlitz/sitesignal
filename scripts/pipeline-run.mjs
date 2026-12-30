/**
 * The whole routine pipeline, with nobody signed in:
 * collect permits → research them → check qualification → match →
 * check subscriptions → reports.
 *
 *   pnpm pipeline:run              one run now
 *   pnpm pipeline:run --remote     allow a database that is not on this machine
 *   pnpm pipeline:run --schedule   record it as the schedule's run
 *
 * It is safe to run again at any time. It confirms no business, verifies no
 * contact, qualifies no lead and writes to no prospect. A stage that fails is
 * retried, recorded and does not stop the later ones; the run then exits 1.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import "./lib/typescript.mjs";

const root = resolve(import.meta.dirname, "..");
const { fetchFeatures, rowsFromFeatures, SERVICE_URL, SOURCE_NAME } = await import("../src/lib/pipeline/county-service.ts");
const { countDecisions, loadEvaluations } = await import("../src/lib/pipeline/operations.ts");
const { pingHeartbeat } = await import("../src/lib/reports/heartbeat.ts");
const { stripeClient } = await import("../src/lib/stripe/client.ts");
const { stripeSettings } = await import("../src/lib/stripe/rules.ts");
const { syncCompany } = await import("../src/lib/stripe/sync.ts");

const flags = new Set(process.argv.slice(2));
const env = process.env;
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const local = (address) => /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(address);
const url = env.NEXT_PUBLIC_SUPABASE_URL;
if (!url || !env.SUPABASE_SECRET_KEY) fail("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY");
if (!local(url) && !flags.has("--remote")) fail("That database is not on this machine. Add --remote to write to it.");
// Another address for the county service is for tests, so only this machine's.
const service = env.COUNTY_SERVICE_URL || SERVICE_URL;
if (service !== SERVICE_URL && !local(service)) fail("COUNTY_SERVICE_URL may only point at this machine.");
const supabase = createClient(url, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

const DAYS = Number(env.PIPELINE_DAYS) || 180;
const PAUSES = [Number(env.PIPELINE_RETRY_MS ?? 5_000), Number(env.PIPELINE_RETRY_MS ?? 30_000)];
const AUTHORITY = "Loudoun County Department of Building and Development";

const ask = async (what, request) => {
  const { data, error } = await request;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};

async function collect() {
  const authority = await ask(
    "Could not read the issuing authority",
    supabase.from("permit_authorities").select("id, county_id").eq("name", AUTHORITY).eq("active", true).single(),
  );
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString().slice(0, 10);
  const features = await fetchFeatures(since, { base: service });
  const rows = rowsFromFeatures(features, { id: authority.id, countyId: authority.county_id });
  const payload = rows.map(({ row, permitNumber, kind, record, compare }) => ({
    row, permit_number: permitNumber, kind, record, compare,
  }));
  const results = await ask(
    "Could not import the permits",
    supabase.rpc("import_county_permits", {
      p_rows: payload,
      p_commit: true,
      p_file_name: `${SOURCE_NAME}, issued since ${since}`,
      p_file_sha256: createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
      p_authority_id: authority.id,
      p_source_url: SERVICE_URL,
    }),
  );
  const counts = { received: features.length };
  for (const { outcome } of results) counts[outcome] = (counts[outcome] ?? 0) + 1;
  if (counts.failed) throw new Error(`${counts.failed} rows could not be saved. The rest were.`);
  return { counts };
}

const WEEK = 7 * 86_400_000;
const recent = (file) => {
  try {
    return Date.now() - statSync(file).mtimeMs < WEEK;
  } catch {
    return false;
  }
};

/** The M28 research run. Listings are downloaded again once a week. */
async function research() {
  const { count, error } = await supabase.from("permits").select("id", { count: "exact", head: true }).is("removed_at", null);
  if (error) throw new Error(`Could not count permits: ${error.message}`);
  if (!count) return { outcome: "skipped", detail: "No permits are held." };
  const cache = resolve(env.RESEARCH_CACHE || join(root, ".research"));
  const args = [join(root, "scripts/research-run.mjs")];
  if (flags.has("--remote")) args.push("--remote");
  const held = ["overture.geojsonl", "nppes.json", "loudoun-business.json"];
  if (env.RESEARCH_WEBSITES === "1") held.push("websites.json");
  if (held.every((file) => recent(join(cache, file)))) args.push("--skip-download");
  const child = spawnSync(process.execPath, args, { encoding: "utf8", env, timeout: 20 * 60_000 });
  process.stdout.write(child.stdout ?? "");
  if (child.status !== 0) {
    const why = (child.stderr ?? "").split("\n").filter((line) => /was not loaded|Error/.test(line)).join(" ");
    throw new Error(why || "Research did not finish.");
  }
  const run = await ask(
    "Could not read the research run",
    supabase.from("research_runs").select("counts").order("seq", { ascending: false }).limit(1).single(),
  );
  return { counts: run.counts };
}

async function check() {
  return { counts: countDecisions(await loadEvaluations(supabase)) };
}

async function match() {
  const counts = await ask("Could not match", supabase.rpc("auto_assign"));
  return counts.enabled ? { counts } : { outcome: "skipped", detail: "Automatic matching is off.", counts };
}

/**
 * Reads each customer's subscription from Stripe, in case a notification was
 * lost. It sends no email. Test keys only, like the rest of billing.
 */
async function billing() {
  const settings = stripeSettings(env);
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!settings || !key) return { outcome: "skipped", detail: "Billing isn't set up." };
  const companies = await ask(
    "Could not read the customers",
    supabase.from("companies").select("id, stripe_customer_id").not("stripe_customer_id", "is", null),
  );
  // The same signed path the webhook uses, so the server key writes nothing here.
  const database = createClient(url, key, { auth: { persistSession: false } });
  const stripe = stripeClient(settings);
  const counts = { checked: 0, failed: 0 };
  for (const company of companies) {
    try {
      const result = await syncCompany(stripe, database, settings, {
        companyId: company.id, customerId: company.stripe_customer_id, email: null,
      });
      if (result === "not_set_up") return { outcome: "skipped", detail: "Billing isn't set up in the database.", counts };
      counts.checked += 1;
    } catch (error) {
      console.error(`Subscription check: ${error.message}`);
      counts.failed += 1;
    }
  }
  if (counts.failed) throw new Error(`${counts.failed} customers could not be checked.`);
  return { counts };
}

/** The reports job has its own schedule on the host; this calls it only when asked to. */
async function reports() {
  const target = env.PIPELINE_REPORTS_URL?.trim();
  if (!target) return { outcome: "skipped", detail: "Left to the reports schedule." };
  if (!target.startsWith("https://") && !local(target)) throw new Error("PIPELINE_REPORTS_URL must use https.");
  const response = await fetch(target, {
    headers: { authorization: `Bearer ${env.CRON_SECRET ?? ""}` },
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`The reports job answered ${response.status}`);
  const answer = await response.json();
  return { counts: { ...answer.counts, deferred: answer.deferred ?? 0 } };
}

const started = await ask("Could not start", supabase.rpc("pipeline_start", { p_trigger: flags.has("--schedule") ? "schedule" : "manual" }));
if (started.result === "busy") {
  console.log("Another run is under way. Nothing was done.");
  process.exit(0);
}

let failures = 0;
for (const [stage, work] of Object.entries({ collect, research, evaluate: check, match, billing, reports })) {
  const begun = Date.now();
  let attempts = 0;
  let result;
  while (!result) {
    attempts += 1;
    try {
      result = { outcome: "ok", ...(await work()) };
    } catch (error) {
      console.error(`${stage}, attempt ${attempts}: ${error.message}`);
      if (attempts > PAUSES.length) result = { outcome: "failed", detail: error.message };
      else await new Promise((done) => setTimeout(done, PAUSES[attempts - 1]));
    }
  }
  if (result.outcome === "failed") failures += 1;
  console.log(`${stage}: ${result.outcome}${result.detail ? ` (${result.detail})` : ""} ${JSON.stringify(result.counts ?? {})}`);
  await ask(
    "Could not record the step",
    supabase.rpc("pipeline_step", {
      p_run_id: started.runId,
      p_stage: stage,
      p_outcome: result.outcome,
      p_attempts: attempts,
      p_counts: result.counts ?? {},
      p_detail: (result.detail ?? "").slice(0, 500),
      p_duration_ms: Date.now() - begun,
    }),
  );
}
await ask("Could not finish", supabase.rpc("pipeline_finish", { p_run_id: started.runId }));
if (failures) process.exitCode = 1;
else await pingHeartbeat(env.HEARTBEAT_URL);
