import { expect, test, type Page } from "@playwright/test";
import { makeAdmin, overflow, signIn } from "../helpers/browser";
import { leadVersion, qualifiedLead, subscribedCompany } from "../helpers/sent-lead";
import { cleanUp, createAdmin, retirePermits, subscribe } from "../helpers/supabase";

const RUN = `REPE-${Date.now()}`;
const users: string[] = [];
let ui: { id: string; email: string };
let api: Awaited<ReturnType<typeof createAdmin>>;
let next = 0;

test.beforeAll(async () => {
  ui = await makeAdmin("reports");
  api = await createAdmin();
  users.push(ui.id, api.userId);
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

/**
 * Fills the introduction once the page is listening: text put in before then
 * isn't seen. An empty value only waits.
 */
async function write(page: Page, text: string) {
  const field = page.getByLabel("Introduction (optional)");
  const save = page.getByRole("button", { name: "Save introduction" });
  await expect(async () => {
    await field.fill("");
    await field.fill("x");
    await expect(save).toBeEnabled({ timeout: 500 });
  }).toPass();
  await field.fill(text);
}

async function prepared(label = "Practice") {
  const n = next++;
  const account = await subscribedCompany(`${RUN} Cleaning ${n}`, users);
  const lead = await qualifiedLead(api, `${RUN}-${n}`, `${RUN} ${label} ${n}`);
  const { data } = await api.client.rpc("assign_lead", {
    p_lead_id: lead.id,
    p_company_id: account.id,
    p_version: await leadVersion(lead.id),
  });
  expect(data).toBe("assigned");
  return { account, lead };
}

test("a due report is reviewed with its email, and the introduction added", async ({ page }) => {
  const { account, lead } = await prepared();
  await signIn(page, ui.email);
  await page.goto("/admin/reports");
  const row = page.getByRole("row").filter({ hasText: account.name });
  await expect(row).toContainText("Report 1");
  await expect(row).toContainText("1 ready");
  await row.getByRole("link", { name: account.name }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(account.name);
  await expect(page.getByRole("table", { name: "Assigned leads" })).toContainText(lead.name);
  await expect(page.getByRole("heading", { name: /1 of 6 with this report/ })).toBeVisible();
  const email = page.frameLocator('iframe[title="Email as it will look"]');
  await expect(email.getByRole("heading", { name: lead.name })).toBeVisible();
  await expect(email.getByText(/703-555-/)).toBeVisible();
  await expect(email.getByText("We haven't confirmed")).toBeVisible();
  // Sending is not built yet.
  await expect(page.getByRole("button", { name: /send/i })).toHaveCount(0);

  await write(page, "A <b>busy</b> fortnight.");
  await page.getByRole("button", { name: "Save introduction" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(email.getByText("A <b>busy</b> fortnight.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Introduction (optional)")).toHaveValue("A <b>busy</b> fortnight.");
});

test("a lead that no longer fits is held back with the reason", async ({ page }) => {
  const { account, lead } = await prepared();
  await subscribe(account.id, { status: "canceled", paid_through: "2000-01-01T00:00:00Z" });
  await signIn(page, ui.email);
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: account.name })).toHaveCount(0);
  await page.goto(`/admin/reports/${account.id}`);
  const held = page.getByRole("region", { name: "Held back" });
  await expect(held).toContainText(lead.name);
  await expect(held).toContainText("No active subscription");
  await expect(page.getByText("No email to preview")).toBeVisible();
});

test("the report screens work from the keyboard and fit every width", async ({ page }) => {
  const { account } = await prepared("A Deliberately Long Practice Name For A Narrow Screen");
  await signIn(page, ui.email);
  await page.goto(`/admin/reports/${account.id}`);
  await write(page, "");
  await page.getByLabel("Introduction (optional)").focus();
  await page.keyboard.type("Typed from the keyboard.");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Save introduction" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  for (const width of [1440, 768, 390]) {
    for (const [path, label] of [
      ["/admin/reports", "reports-due"],
      [`/admin/reports/${account.id}`, "reports-one"],
    ]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(page), `${label} at ${width}`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) {
        await page.screenshot({ path: `${process.env.SHOTS}/${label}-${width}.png`, fullPage: true });
      }
    }
  }

  // The preview on a phone, scrolled to: a whole-page capture can't draw it.
  const frame = page.locator('iframe[title="Email as it will look"]');
  await frame.scrollIntoViewIfNeeded();
  const email = frame.contentFrame();
  await expect(email.getByText("Hi Dana,")).toBeInViewport();
  expect(await email.locator("body").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/reports-email-390.png` });
  }
});

test("customers can't reach the report screens", async ({ page }) => {
  const account = await subscribedCompany(`${RUN} Nosy ${next++}`, users);
  await signIn(page, account.email, "/dashboard");
  await page.goto("/admin/reports");
  await expect(page).not.toHaveURL(/\/admin\/reports/);
});
