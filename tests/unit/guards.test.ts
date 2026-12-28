import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Static checks that keep authorization from being forgotten as pages are added. */
function files(dir: string, match: RegExp): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => match.test(name))
    .map((name) => join(dir, name));
}

const PAGE_OR_HANDLER = /(^|[\\/])(page\.tsx|route\.ts|actions\.ts)$/;

// Layouts do not re-run on every navigation, so each page and action checks for itself.
describe.each([
  ["src/app/admin", "requireAdmin"],
  ["src/app/(customer)", "requireCustomer"],
])("%s", (dir, guard) => {
  it.each(files(dir, PAGE_OR_HANDLER))(`%s calls ${guard}`, (file) => {
    expect(readFileSync(file, "utf8")).toContain(`await ${guard}(`);
  });
});

describe("the database secret key", () => {
  it("is never referenced by application code", () => {
    const offenders = files("src", /\.tsx?$/).filter((file) =>
      /SUPABASE_SECRET|SERVICE_ROLE|sb_secret_/.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
