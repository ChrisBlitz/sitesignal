/*
 * Direct access to the local test database as its owner, for what no API key may
 * do: cleaning up lead records, and proving that triggers hold even for a writer
 * who gets past the privileges.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const config = readFileSync("supabase/config.jsonc", "utf8");

/** SUPABASE_DB_CONTAINER, or the container of the project this folder configures. */
function container(): string {
  const named = process.env.SUPABASE_DB_CONTAINER;
  if (named) return named;
  const project = /"project_id":\s*"([^"]+)"/.exec(config)?.[1];
  const apiPort = /"api":\s*\{[^}]*?"port":\s*(\d+)/.exec(config)?.[1];
  const usedPort = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://unset").port;
  // Otherwise the tests would be writing to one database and reading another.
  if (!project || apiPort !== usedPort) {
    throw new Error("supabase/config.jsonc and .env.local point at different databases");
  }
  return `supabase_db_${project}`;
}

/** Runs SQL as the database owner and returns its output. Throws what psql reports. */
export function ownerSql(statement: string): string {
  return execFileSync(
    "docker",
    ["exec", "-i", container(), "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-q"],
    { input: statement, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
  ).trim();
}

/** A quoted SQL string, for values the tests made themselves. */
export const sqlText = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** True only for a database that exists to be thrown away. */
export const disposable = process.env.TEST_DATABASE_DISPOSABLE === "1";

export interface OwnerResult {
  error: { code: string; message: string } | null;
}

/** One write as the database owner, reporting a refusal the way the API does. */
export function ownerWrite(statement: string): OwnerResult {
  try {
    ownerSql(`\\set VERBOSITY verbose\n${statement};`);
    return { error: null };
  } catch (thrown) {
    const stderr = String((thrown as { stderr?: string }).stderr ?? "");
    const found = /ERROR:\s+(\w{5}):\s*(.*)/.exec(stderr);
    if (!found) throw thrown;
    return { error: { code: found[1], message: found[2] } };
  }
}

const literal = (value: unknown): string =>
  value === null
    ? "null"
    : sqlText(typeof value === "object" ? JSON.stringify(value) : String(value));

const matching = (where: Record<string, unknown>) =>
  Object.entries(where)
    .map(([column, value]) => `${column} = ${literal(value)}`)
    .join(" and ");

export const ownerUpdate = (
  table: string,
  values: Record<string, unknown>,
  where: Record<string, unknown>,
) =>
  ownerWrite(
    `update public.${table} set ${Object.entries(values)
      .map(([column, value]) => `${column} = ${literal(value)}`)
      .join(", ")} where ${matching(where)}`,
  );

export const ownerInsert = (table: string, values: Record<string, unknown>) =>
  ownerWrite(
    `insert into public.${table} (${Object.keys(values).join(", ")}) values (${Object.values(values)
      .map(literal)
      .join(", ")})`,
  );

export const ownerDelete = (table: string, where: Record<string, unknown>) =>
  ownerWrite(`delete from public.${table} where ${matching(where)}`);
