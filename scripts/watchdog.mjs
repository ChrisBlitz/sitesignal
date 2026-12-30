/**
 * Says whether the automation is alive, from outside it: stale or failed runs
 * and unconfirmed report sends. Read only.
 *
 *   pnpm watchdog [--remote]
 *
 * Exits 1 when something is wrong. With ALERT_WEBHOOK_URL (https) set, it also
 * posts {"text": ...} there. It sends nothing else and no names or addresses.
 */
import { createClient } from "@supabase/supabase-js";
import "./lib/typescript.mjs";

const { problemsFrom } = await import("../src/lib/operations/watchdog.ts");

const env = process.env;
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
if (!url || !env.SUPABASE_SECRET_KEY) fail("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url) && !process.argv.includes("--remote")) {
  fail("That database is not on this machine. Add --remote to read it.");
}
const supabase = createClient(url, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

const [runs, sends] = await Promise.all([
  supabase.from("pipeline_runs").select("trigger, started_at, finished_at, steps:pipeline_steps(stage, outcome)").order("seq", { ascending: false }).limit(20),
  supabase.from("report_sends").select("id", { count: "exact", head: true }).eq("status", "sending"),
]);
if (runs.error || sends.error) fail(`Could not read the database: ${(runs.error ?? sends.error).message}`);

const problems = problemsFrom({ runs: runs.data, unconfirmedSends: sends.count ?? 0 }, new Date());
if (!problems.length) {
  console.log("The automation looks healthy.");
  process.exit(0);
}
console.error(problems.join("\n"));
const target = env.ALERT_WEBHOOK_URL?.trim();
if (target) {
  if (!target.startsWith("https://")) fail("ALERT_WEBHOOK_URL must use https.");
  const sent = await fetch(target, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: `SiteSignal needs a look:\n${problems.join("\n")}` }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!sent?.ok) console.error("The alert could not be delivered.");
}
process.exit(1);
