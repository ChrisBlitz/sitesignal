import { expect, test } from "@playwright/test";
import { addPermit, makeAdmin, overflow, signIn } from "../helpers/browser";
import { cleanUp, retirePermits, serviceClient, signUpConfirmed } from "../helpers/supabase";

// Made-up permits. Recent dates and high scores keep them on the first page.
const RUN = `OPE-${Date.now()}`;
const users: string[] = [];
let email: string;
const ids: Record<string, string> = {};

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const admin = await makeAdmin("opportunity-admin");
  users.push(admin.id);
  email = admin.email;
  for (const [key, description] of [
    ["dental", "New tenant fit-up for dental office"],
    ["roof", "Commercial re-roof"],
    ["diner", "Renovation of dining area"],
  ]) {
    ids[key] = await addPermit(`${RUN}-${key}`, `1 ${RUN} Way Suite 4`, "Ashburn", "2026-12-20");
    const changed = await serviceClient()
      .from("permits")
      .update({ description, project_type: key === "roof" ? "interior_alteration" : "tenant_improvement" })
      .eq("id", ids[key]);
    if (changed.error) throw changed.error;
  }
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

test("the queue ranks permits, hides excluded ones and explains each", async ({ page }) => {
  await signIn(page, email);
  await page.goto("/admin/research");
  const item = (key: string) => page.locator(`a[href="/admin/research/${ids[key]}"]`);
  await expect(item("dental")).toContainText("Relevant, score 90");
  await expect(item("dental")).toContainText("Next: ");
  await expect(item("roof")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("excluded not shown");

  await page.getByLabel("Class").selectOption("excluded");
  await expect(page).toHaveURL(/show=excluded/);
  await expect(item("roof")).toContainText("Excluded: No tenant space involved");
  await expect(item("dental")).toHaveCount(0);

  await page.getByLabel("Class").selectOption("relevant");
  await page.getByLabel("Sort by").selectOption("date");
  await expect(page).toHaveURL(/show=relevant&sort=date/);
  await item("dental").click();

  const panel = page.getByRole("region", { name: "Opportunity estimate" });
  await expect(panel).toContainText("Score 90 of 100");
  await expect(panel).toContainText("Assumption:");
  await expect(panel).toContainText("Square footage");
  await expect(panel).toContainText("doesn't qualify the lead");

  await page.goto(`/admin/permits/${ids.diner}`);
  await expect(panel).toContainText("Excluded: Business type not served");
  await expect(panel).not.toContainText("Score ");
});

test("the screens fit every width, and the summary counts the permits", async ({ page }) => {
  await signIn(page, email);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      "/admin/research",
      "/admin/research?show=all",
      `/admin/research/${ids.dental}`,
      `/admin/permits/${ids.dental}`,
      "/admin/research/summary",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(page), `${path} at ${width}`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS && (width === 390 || width === 1440)) {
        const name = path.replace(/[0-9a-f-]{36}/, "one").replace(/\W+/g, "_");
        await page.screenshot({ path: `${process.env.SHOTS}/m20${name}-${width}.png`, fullPage: true });
      }
    }
  }
  await expect(page.getByRole("table", { name: "By month issued" })).toContainText("December 2026");
  await expect(page.getByText("Permit activity, not leads.")).toBeVisible();
});

test("a customer can't open the classification", async ({ page }) => {
  const customer = await signUpConfirmed({ full_name: "Casey", company_name: `${RUN} Cleaning` });
  users.push(customer.userId);
  await signIn(page, customer.email, "/dashboard");
  for (const path of ["/admin/research", "/admin/research/summary"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/no-access");
  }
});
