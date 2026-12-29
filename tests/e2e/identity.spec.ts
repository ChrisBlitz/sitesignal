import { expect, test, type Page } from "@playwright/test";
import { addPermit, makeAdmin, overflow, signIn } from "../helpers/browser";
import { cleanUp, retirePermits, serviceClient, signUpConfirmed } from "../helpers/supabase";

// Made-up permits and businesses.
const RUN = `IDE-${Date.now()}`;
const NAME = `${RUN} Quillfeather Dental`;
const OTHER = `${RUN} Bramblewick Studio`;
const users: string[] = [];
let email: string;
let permitId: string;
let secondId: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const admin = await makeAdmin("identity-admin");
  users.push(admin.id);
  email = admin.email;
  permitId = await addPermit(`${RUN}-one`, `1 ${RUN} Way Suite 4`, "Ashburn", "2026-12-20");
  secondId = await addPermit(`${RUN}-two`, `1 ${RUN} Way Suite 4`, "Ashburn", "2026-12-21");
  const changed = await serviceClient()
    .from("permits")
    .update({ description: `New office for ${NAME}, PLLC` })
    .eq("id", permitId);
  if (changed.error) throw changed.error;
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

const panel = (page: Page) => page.getByRole("region", { name: "Business identity" });

async function shot(page: Page, name: string) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/m21-${name}.png`, fullPage: true });
}

test("a suggested name is added, supported and confirmed, then used", async ({ page }) => {
  await signIn(page, email);
  await page.goto(`/admin/research/${permitId}`);
  await panel(page).getByRole("button", { name: `Add ${NAME}, PLLC` }).click();
  const candidates = panel(page).getByRole("list", { name: "Businesses for this permit" });
  await expect(candidates).toContainText("Proposed");
  await expect(candidates).toContainText("Not supported");

  // The permit's words alone are not enough.
  await candidates.getByRole("button", { name: /^Confirm / }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Add an outside source");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await candidates.getByRole("button", { name: /^Add evidence/ }).click();
  await dialog.getByRole("button", { name: "Save evidence" }).click();
  await expect(dialog).toContainText("Check the fields marked below");
  await dialog.getByLabel("Link").fill("https://quillfeather.example.com/contact");
  await dialog.getByLabel("What it shows").fill("The contact page lists this address and suite.");
  await dialog.getByLabel("It places the business at this street address").check();
  await dialog.getByLabel("It names this suite or unit").check();
  await dialog.getByRole("button", { name: "Save evidence" }).click();
  await expect(dialog).toBeHidden();
  await expect(candidates).toContainText("Supported");

  await candidates.getByRole("button", { name: /^Confirm / }).click();
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(dialog).toBeHidden();
  await expect(candidates).toContainText("Identity confirmed");

  await candidates.getByRole("button", { name: /^Use this name/ }).click();
  await expect(page.getByLabel("Business name", { exact: true })).toHaveValue(`${NAME}, PLLC`);
  await shot(page, "panel-1440");

  await page.goto("/admin/research?show=all");
  await expect(page.locator(`a[href="/admin/research/${permitId}"]`)).toContainText("Business: identity confirmed");
});

test("a second record is compared, merged, undone and rejected", async ({ page }) => {
  await signIn(page, email);
  await page.goto(`/admin/research/${secondId}`);
  await panel(page).getByRole("button", { name: "Add a business" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Business name, if new").fill(OTHER);
  await dialog.getByLabel("Website, if new (optional)").fill("https://quillfeather.example.com");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toBeHidden();
  const first = page.getByRole("button", { name: `Details of ${NAME}, PLLC` });

  await page.goto(`/admin/research/${permitId}`);
  await first.click();
  await dialog.getByLabel("Website").fill("https://www.quillfeather.example.com");
  await dialog.getByRole("button", { name: "Save details" }).click();
  await expect(dialog).toBeHidden();

  await page.goto("/admin/research/identities");
  const pairs = page.getByRole("region", { name: "Possible duplicates" });
  const pair = pairs.getByRole("listitem").filter({ hasText: OTHER });
  await expect(pair).toContainText("Same website: quillfeather.example.com");
  await shot(page, "review-1440");
  await pair.getByRole("button", { name: /are the same business/ }).click();
  await dialog.getByRole("button", { name: "Merge" }).click();
  await expect(dialog).toBeHidden();
  await expect(pair).toHaveCount(0);
  const merged = page.getByRole("region", { name: "Recorded as one" });
  await merged.getByRole("button", { name: new RegExp(`Undo merge: ${RUN}`) }).click();
  await expect(pair).toHaveCount(1);
  await pair.getByRole("button", { name: /are different/ }).click();
  await expect(pair).toHaveCount(0);

  await page.goto(`/admin/research/${secondId}`);
  await panel(page).getByRole("button", { name: `Reject ${OTHER}` }).click();
  await dialog.getByRole("button", { name: "Reject" }).click();
  await expect(dialog).toContainText("Check the fields marked below");
  await dialog.getByLabel("Why").fill("Different suite.");
  await dialog.getByRole("button", { name: "Reject" }).click();
  await expect(dialog).toBeHidden();
  await expect(panel(page)).toContainText("Rejected");
});

test("the screens fit every width", async ({ page }) => {
  await signIn(page, email);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path] of [
      ["panel", `/admin/research/${permitId}`],
      ["review", "/admin/research/identities"],
      ["queue", "/admin/research?show=all"],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(page), `${path} at ${width}`).toBeLessThanOrEqual(0);
      if (width === 390 || width === 768) await shot(page, `${name}-${width}`);
    }
    await page.goto(`/admin/research/${permitId}`);
    await panel(page).getByRole("button", { name: /^Add evidence/ }).click();
    expect(await overflow(page), `dialog at ${width}`).toBeLessThanOrEqual(0);
    if (width === 390) await shot(page, "dialog-390");
    await page.keyboard.press("Escape");
  }
});

test("a customer can't open identification", async ({ page }) => {
  const customer = await signUpConfirmed({ full_name: "Casey", company_name: `${RUN} Cleaning` });
  users.push(customer.userId);
  await signIn(page, customer.email, "/dashboard");
  await page.goto("/admin/research/identities");
  await expect(page).toHaveURL("/no-access");
});
