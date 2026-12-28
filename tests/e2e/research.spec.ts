import { expect, test, type Page } from "@playwright/test";
import {
  cleanUp,
  createConfirmedUser,
  loudounAuthority,
  PASSWORD,
  retirePermits,
  serviceClient,
  uniqueEmail,
} from "../helpers/supabase";

// Fictional records in a throwaway local database, removed afterwards.
const RUN = `E2R-${Date.now()}`;
const NAME = `Juniper Dental ${RUN}`;
const email = uniqueEmail("research-admin");
let adminId: string;
const ids: Record<string, string> = {};

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const service = serviceClient();
  adminId = await createConfirmedUser(email);
  await service.from("users").upsert({ id: adminId, email, name: "Research Desk" });
  await service.from("platform_admins").insert({ user_id: adminId });

  const authority = await loudounAuthority();
  for (const [key, address] of [
    ["main", `${RUN} Copper Kettle Ct, Suite 200`],
    ["second", `${RUN} Copper Kettle Ct, Suite 210`],
    ["other", `${RUN} Harness Mill Rd`],
  ]) {
    const { data, error } = await service
      .from("permits")
      .insert({
        permit_number: `${RUN}-${key}`,
        issuing_authority_id: authority.id,
        address,
        city: "Sterling",
        county_id: authority.county_id,
        project_type: "tenant_improvement",
        issue_date: "2026-02-24",
        description: "Automated test record.",
        source_url: "https://records.example.com/1",
      })
      .select("id")
      .single();
    if (error) throw error;
    ids[key] = data.id;
  }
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

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const checklist = (page: Page) => page.getByRole("complementary", { name: "Qualification checklist" });
const count = (page: Page) => checklist(page).getByRole("status");
const save = (page: Page) => page.getByRole("button", { name: "Save draft" });
const addressBox = (page: Page) => page.getByRole("checkbox", { name: /occupy or manage/ });
const evidenceBox = (page: Page) => page.getByRole("checkbox", { name: /the evidence supports it/ });
const phone = (page: Page) => page.getByLabel("Business phone", { exact: true });

test("research is filled in, saved, and found again after a reload", async ({ page }) => {
  await signIn(page);
  await page.goto(`/admin/permits/${ids.main}`);
  await page.getByRole("link", { name: "Start research" }).click();
  await expect(count(page)).toHaveText("3 of 9 requirements met");
  await expect(addressBox(page)).toBeDisabled();

  await page.getByLabel("Business name").fill(NAME);
  await page.getByLabel("Business type").selectOption({ label: "Dental office" });
  await addressBox(page).check();
  await phone(page).fill("703-555-0143");
  await page.getByLabel("Phone status").selectOption({ label: "Verified" });
  await page.getByLabel("Who to ask for").fill("Office manager");
  await page.getByLabel("Why this business may need cleaning").fill("Moving into a fitted-out suite.");
  await page.getByLabel("Evidence source", { exact: true }).selectOption({ label: "Permit record" });
  await page.getByLabel("What the source says").fill("Tenant fit-out for a dental office.");
  await evidenceBox(page).check();
  await page.getByLabel("Square footage", { exact: true }).fill("2,400");
  await page.getByLabel("Source of square footage").selectOption({ label: "Permit record" });
  await expect(count(page)).toHaveText("9 of 9 requirements met");
  await expect(page.getByRole("button", { name: "Qualify lead" })).toBeDisabled();

  await save(page).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
  await expect(phone(page)).toHaveValue("703-555-0143");
  await expect(page.getByLabel("Phone status")).toHaveValue("verified");
  await expect(page.getByText(/^Verified .* by phone call$/)).toBeVisible();
  await expect(addressBox(page)).toBeChecked();
  await expect(page.getByLabel("Source of square footage")).toHaveValue("permit");
  await expect(count(page)).toHaveText("9 of 9 requirements met");
});

test("changing a fact clears what was confirmed about it, and undoing restores it", async ({ page }) => {
  await signIn(page);
  await page.goto(`/admin/research/${ids.main}`);

  await page.getByLabel("Business name").fill("Another Business");
  await expect(addressBox(page)).not.toBeChecked();
  await expect(evidenceBox(page)).not.toBeChecked();
  await expect(page.getByLabel("Phone status")).toHaveValue("not_researched");
  await expect(count(page)).toHaveText("6 of 9 requirements met");
  await expect(page.getByText("Unsaved changes")).toBeVisible();

  await page.getByLabel("Business name").fill(NAME);
  await expect(addressBox(page)).toBeChecked();
  await expect(page.getByLabel("Phone status")).toHaveValue("verified");
  await expect(page.getByText("Unsaved changes")).toBeHidden();

  await phone(page).fill("703-555-0199");
  await expect(page.getByLabel("Phone status")).toHaveValue("not_researched");
  await expect(addressBox(page)).toBeChecked();

  // Leaving with unsaved changes asks first.
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Permit page" }).click();
  await expect(phone(page)).toHaveValue("703-555-0199");

  await save(page).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await expect(count(page)).toHaveText("8 of 9 requirements met");
});

test("an impossible entry is refused beside its field", async ({ page }) => {
  await signIn(page);
  await page.goto(`/admin/research/${ids.other}`);
  await phone(page).fill("12345");
  await save(page).click();
  await expect(page.getByText("Enter a 10-digit phone number.")).toBeVisible();
  await expect(phone(page)).toBeFocused();
});

test("a draft can be completed and saved with the keyboard", async ({ page }) => {
  await signIn(page);
  await page.goto(`/admin/research/${ids.other}`);
  const name = page.getByLabel("Business name");
  await expect(name).toBeEnabled();
  await name.focus();
  await page.keyboard.type(`Keyboard Office ${RUN}`);
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Business type")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(addressBox(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(addressBox(page)).toBeChecked();
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Draft saved.")).toBeVisible();
});

test("two permits are grouped under one lead, and ungrouped again", async ({ page }) => {
  await signIn(page);

  // Before it has a lead, the second suite is offered the first suite's lead.
  await page.goto(`/admin/research/${ids.second}`);
  const similar = page.getByRole("region", { name: "Possibly the same business" });
  await expect(similar).toContainText(NAME);

  // The same business at the same address can't become a second lead.
  await page.goto(`/admin/research/${ids.main}`);
  const nearby = page.getByRole("region", { name: "Other permits on this street" });
  await nearby.getByRole("button", { name: `Add ${RUN}-second to this lead` }).click();
  await expect(page.getByText("Permits updated.")).toBeVisible();
  const grouped = page.getByRole("region", { name: "Permits for this lead" });
  await expect(grouped.getByRole("listitem")).toHaveCount(2);

  // A main permit at another suite undoes what was confirmed about the address.
  await grouped.getByRole("button", { name: `Make ${RUN}-second the main permit` }).click();
  await expect(page.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
  await expect(page.getByText(`${RUN}-second`).first()).toBeVisible();
  await expect(addressBox(page)).not.toBeChecked();

  // The other permit's workspace is the same lead.
  await page.goto(`/admin/research/${ids.second}`);
  await expect(page.getByLabel("Business name")).toHaveValue(NAME);

  await grouped.getByRole("button", { name: `Remove ${RUN}-main from this lead` }).click();
  await expect(page.getByText("Permits updated.")).toBeVisible();
  await expect(grouped).toBeHidden();

  // Put back from its own workspace, so the screenshots show a grouped lead.
  await page.goto(`/admin/research/${ids.main}`);
  await similar.getByRole("button", { name: "Add this permit to it" }).click();
  await expect(grouped.getByRole("listitem")).toHaveCount(2);
});

test("research screens fit desktop, tablet and phone", async ({ page }) => {
  await signIn(page);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path] of [
      ["queue", "/admin/research"],
      ["workspace", `/admin/research/${ids.second}`],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) {
        // Wait until the form is usable, so nothing is captured mid-load.
        if (name === "workspace") await expect(save(page)).toBeEnabled();
        await page.screenshot({
          path: `${process.env.SHOTS}/${name}-${width}.png`,
          fullPage: true,
          animations: "disabled",
        });
      }
    }
  }
});

test("a signed-out visitor cannot open research screens", async ({ page }) => {
  for (const path of ["/admin/research", `/admin/research/${ids.main}`]) {
    await page.goto(path);
    await expect(page).toHaveURL("/login");
  }
});
