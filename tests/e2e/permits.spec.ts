import { expect, test, type Page } from "@playwright/test";
import {
  cleanUp,
  createConfirmedUser,
  PASSWORD,
  retirePermits,
  serviceClient,
  uniqueEmail,
} from "../helpers/supabase";

// Fictional records in a throwaway local database, removed afterwards.
const RUN = `E2E-${Date.now()}`;
const email = uniqueEmail("permit-admin");
let adminId: string;

const AUTHORITY = "Loudoun County Department of Building and Development";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const service = serviceClient();
  adminId = await createConfirmedUser(email);
  await service.from("users").upsert({ id: adminId, email, name: "Research Desk" });
  await service.from("platform_admins").insert({ user_id: adminId });
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp([adminId]);
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/admin");
}

async function fill(page: Page, number: string, address: string, county = "Loudoun") {
  await page.goto("/admin/permits/new");
  await page.getByLabel("Permit number").fill(number);
  await page.getByLabel("Issuing authority").selectOption({ label: AUTHORITY });
  await page.getByLabel("Property address").fill(address);
  await page.getByLabel("City").fill("Sterling");
  await page.getByLabel("County").selectOption({ label: county });
  await page.getByLabel("Project type").selectOption({ label: "Tenant improvement" });
  await page.getByLabel("Issue date").fill("2026-02-24");
  await page.getByLabel("Description").fill("Automated test record.");
  await page.getByLabel("Source link").fill("https://records.example.com/1");
  await page.getByRole("button", { name: "Add permit" }).click();
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("an admin adds a permit, then finds it by search and filters", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/permits/new");
  await page.getByRole("button", { name: "Add permit" }).click();
  await expect(page.getByText("Enter the permit number.")).toBeVisible();
  await expect(page.getByText("Choose a county.")).toBeVisible();

  await fill(page, `${RUN}-1`, "1240 Copper Kettle Ct, Suite 200");
  await expect(page.getByRole("status").first()).toHaveText("Permit added.");
  await expect(page.getByText("Not found")).toBeVisible();
  await expect(page.getByRole("link", { name: /records\.example\.com/ })).toHaveAttribute(
    "rel",
    "noopener noreferrer",
  );

  // Only counties with an active building-permit authority can be chosen.
  await page.goto("/admin/permits/new");
  await expect(page.getByLabel("County").locator("option")).toHaveText(["Choose a county", "Loudoun"]);
  await fill(page, `${RUN}-2`, "3300 Harness Mill Rd");
  await expect(page.getByRole("status").first()).toHaveText("Permit added.");

  await page.goto("/admin/permits");
  const table = page.getByRole("table", { name: "Permits" });
  const search = page.getByRole("searchbox");

  await search.fill(`${RUN}-1`);
  await expect(page).toHaveURL(new RegExp(`q=${RUN}-1`));
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(search).toBeFocused();

  await search.fill("harness mill");
  await expect(table).toContainText(`${RUN}-2`);
  await page.getByLabel("County").selectOption({ label: "Fairfax" });
  await expect(page.getByText("No permits match")).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(search).toHaveValue("");
  await expect(page.getByLabel("County")).toHaveValue("");

  // Searched for this run only: other specs qualify permits of their own meanwhile.
  await search.fill(RUN);
  await expect(page).toHaveURL(new RegExp(`q=${RUN}`));
  await page.getByLabel("Research status").selectOption({ label: "Qualified" });
  await expect(page.getByText("No permits match")).toBeVisible();
});

test("a duplicate is refused and the typed values are kept", async ({ page }) => {
  await signIn(page);
  await fill(page, `${RUN}-1`.toLowerCase(), "Somewhere else");
  await expect(page.getByRole("alert").filter({ hasText: "already added" })).toBeVisible();
  await expect(page.getByLabel("Property address")).toHaveValue("Somewhere else");
});

test("a missing permit and a junk address show not found", async ({ page }) => {
  await signIn(page);
  for (const id of ["00000000-0000-4000-8000-000000000000", "nonsense"]) {
    await page.goto(`/admin/permits/${id}`);
    await expect(page.getByText("Permit not found")).toBeVisible();
  }
});

test("permit screens fit desktop, tablet and phone", async ({ page }) => {
  await signIn(page);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path] of [
      ["list", `/admin/permits?q=${RUN}`],
      ["add", "/admin/permits/new"],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png`, fullPage: true });
    }
    await page.goto(`/admin/permits?q=${RUN}-1`);
    await page.getByRole("link", { name: `${RUN}-1` }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Original permit" })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/detail-${width}.png`, fullPage: true });
  }
});

test("a signed-out visitor cannot open permit screens", async ({ page }) => {
  for (const path of ["/admin/permits", "/admin/permits/new"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/login");
  }
});
