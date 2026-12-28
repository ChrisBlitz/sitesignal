/*
 * Runs the database, integration and browser tests against a database of their
 * own, built from the migrations and removed afterwards. Your local database is
 * neither read nor changed. It can stay running: the ports are different.
 *
 *   pnpm test:isolated            everything
 *   pnpm test:isolated --keep     leave the copy and its database up afterwards
 */
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const keep = process.argv.includes("--keep");
const root = process.cwd();
// Under the home folder: the local Docker setup can't see the system temp folder.
const copy = mkdtempSync(join(homedir(), "sitesignal-test-"));

// Tracked files and new ones, never ignored ones, so no secrets or build output.
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
for (const file of files) {
  mkdirSync(join(copy, dirname(file)), { recursive: true });
  cpSync(join(root, file), join(copy, file));
}
cpSync(join(root, "node_modules"), join(copy, "node_modules"), { recursive: true, verbatimSymlinks: true });

// Its own name and ports: 54xxx becomes 55xxx.
const configPath = join(copy, "supabase/config.jsonc");
const config = readFileSync(configPath, "utf8")
  .replace(/("project_id":\s*)"[^"]*"/, '$1"sitesignal-test"')
  .replace(/("(?:port|shadow_port)":\s*)54(\d{3})/g, "$155$2");
writeFileSync(configPath, config);

const run = (args, env = {}) =>
  spawnSync("pnpm", args, { cwd: copy, stdio: "inherit", env: { ...process.env, ...env } }).status === 0;
const quiet = (args) => execFileSync("pnpm", args, { cwd: copy, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

async function healthy(url, apikey) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const response = await fetch(url, { headers: { apikey } }).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The test database's auth service did not come back up");
}

let passed = false;
try {
  console.log(`Isolated copy: ${copy}`);
  quiet(["exec", "supabase", "start"]);
  const status = Object.fromEntries(
    [...quiet(["exec", "supabase", "status", "-o", "env"]).matchAll(/^(\w+)="?(.*?)"?$/gm)].map((m) => [m[1], m[2]]),
  );
  // At first start the auth service asks for the email templates before the
  // gateway is listening, and the first email goes out with the default one.
  // Restarting it once, with everything up, avoids that.
  execFileSync("docker", ["restart", "supabase_auth_sitesignal-test"], { stdio: "ignore" });
  await healthy(`${status.API_URL}/auth/v1/health`, status.PUBLISHABLE_KEY);
  // Local keys only. Nothing is taken from your own .env.local.
  writeFileSync(
    join(copy, ".env.local"),
    [
      "NEXT_PUBLIC_APP_URL=http://localhost:3000",
      `NEXT_PUBLIC_SUPABASE_URL=${status.API_URL}`,
      `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}`,
      `SUPABASE_SECRET_KEY=${status.SECRET_KEY}`,
      `MAILPIT_URL=${status.MAILPIT_URL}`,
      // Lets the tests that change database permissions run. Only ever set here.
      "TEST_DATABASE_DISPOSABLE=1",
      "",
    ].join("\n"),
  );
  const results = [["test:db"], ["test:integration"], ["exec", "playwright", "test"]].map((step) => run(step));
  passed = results.every(Boolean);
} finally {
  if (keep) {
    console.log(`Kept: ${copy}. Remove it with "pnpm exec supabase stop --no-backup" there, then delete the folder.`);
  } else {
    spawnSync("pnpm", ["exec", "supabase", "stop", "--no-backup"], { cwd: copy, stdio: "ignore" });
    rmSync(copy, { recursive: true, force: true });
  }
}
console.log(passed ? "Isolated run passed." : "Isolated run FAILED.");
process.exitCode = passed ? 0 : 1;
