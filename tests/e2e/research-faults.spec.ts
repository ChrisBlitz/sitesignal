import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { addPermit, makeAdmin, overflow, signIn } from "../helpers/browser";
import { cleanUp, retirePermits, serviceClient } from "../helpers/supabase";

/*
 * These change things other tests would notice (a database permission, a second
 * county's authority, a long queue), so they run by themselves, after the rest.
 */
const RUN = `E2X-${Date.now()}`;
let admin: { id: string; email: string };
let permitId: string;

test.describe.configure({ mode: "serial" });

/** Only ever the local database: the helpers refuse any other. */
const sql = (statement: string) =>
  execFileSync("docker", [
    "exec", "supabase_db_secondApp", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", statement,
  ]);

test.beforeAll(async () => {
  admin = await makeAdmin("faults-admin");
  permitId = await addPermit(`${RUN}-1`, "1 Fault Rd", `${RUN} town`);
});

test.afterAll(async () => {
  sql("grant execute on function public.permits_nearby(uuid) to authenticated");
  await retirePermits(RUN);
  await cleanUp([admin.id]);
});

test("a loading placeholder shows while research is fetched", async ({ page }) => {
  await signIn(page, admin.email);
  await page.goto("/admin/research");
  // Lets the router fetch the loading placeholder before requests are slowed.
  await page.waitForTimeout(1500);
  await page.route("**/admin/research/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  await page.getByRole("link", { name: new RegExp(`${RUN} town`) }).click();
  await expect(page.getByRole("status").filter({ hasText: "Loading" })).toBeVisible();
  await expect(page.getByLabel("Business name")).toBeVisible();
});

test("a failed load says so, and Try again recovers", async ({ page }) => {
  await signIn(page, admin.email);
  sql("revoke execute on function public.permits_nearby(uuid) from authenticated");
  try {
    await page.goto(`/admin/research/${permitId}`);
    await expect(page.getByText("We couldn't load this page")).toBeVisible();
  } finally {
    sql("grant execute on function public.permits_nearby(uuid) to authenticated");
  }
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("Business name")).toBeVisible();
});

test("a county that isn't live is warned about", async ({ page }) => {
  const service = serviceClient();
  const county = await service.from("counties").select("id").eq("name", "Fairfax").single();
  const label = "Fictional Fairfax authority (tests)";
  // Active only long enough to add the permit; permits can't be deleted, so it stays.
  const authority = await service
    .from("permit_authorities")
    .upsert(
      { name: label, county_id: county.data!.id, source_url: "https://records.example.com", active: true },
      { onConflict: "name" },
    )
    .select("id")
    .single();
  expect(authority.error).toBeNull();
  const made = await service
    .from("permits")
    .insert({
      permit_number: `${RUN}-fairfax`,
      issuing_authority_id: authority.data!.id,
      address: "2 Fault Rd",
      city: `${RUN} fairfax`,
      county_id: county.data!.id,
      project_type: "tenant_improvement",
      issue_date: "2026-02-24",
      description: "Automated test record.",
      source_url: "https://records.example.com/1",
    })
    .select("id")
    .single();
  await service.from("permit_authorities").update({ active: false }).eq("id", authority.data!.id);
  expect(made.error).toBeNull();

  await signIn(page, admin.email);
  await page.goto(`/admin/research/${made.data!.id}`);
  await expect(page.getByText(/Fairfax County isn.t live yet/)).toBeVisible();
});

test("a long queue is split into pages", async ({ page }) => {
  // Dated earliest, so they sort to the end and leave other permits where they are.
  for (let i = 0; i < 55; i += 1) {
    await addPermit(`${RUN}-page-${String(i).padStart(2, "0")}`, `${i} Queue Rd`, `${RUN} q`, "2000-01-03");
  }
  await signIn(page, admin.email);
  await page.goto("/admin/research");
  const pages = page.getByRole("navigation", { name: "Pages" });
  await expect(pages).toContainText("Page 1 of 2");
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("link") })).toHaveCount(50);
  await pages.getByRole("link", { name: "Next" }).click();
  await expect(pages).toContainText("Page 2 of 2");
  await expect(page.getByText(`${RUN}-page-00`)).toBeVisible();
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page), `${width}`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await pages.getByRole("link", { name: "Previous" }).click();
  await expect(pages).toContainText("Page 1 of 2");

  await page.goto("/admin/research?page=99");
  await expect(page.getByText("There's nothing on this page")).toBeVisible();
  await page.goto(`/admin/research/${permitId}`);
  await expect(page.getByRole("link", { name: /^See all \d+$/ })).toBeVisible();
});
