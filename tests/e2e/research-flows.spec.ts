import { expect, test, type Page } from "@playwright/test";
import { addPermit, makeAdmin, overflow, signIn } from "../helpers/browser";
import { cleanUp, retirePermits, serviceClient, signUpConfirmed } from "../helpers/supabase";

// Fictional records in a throwaway local database, removed afterwards.
const RUN = `E2F-${Date.now()}`;
const users: string[] = [];
let email: string;
let count = 0;

test.beforeAll(async () => {
  const admin = await makeAdmin("flows-admin");
  users.push(admin.id);
  email = admin.email;
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

/** Each test works in its own town, so no test sees another's permits. */
const town = () => `${RUN} town ${++count}`;
const permit = (address: string, city: string) => addPermit(`${RUN}-${++count}`, address, city);

const name = (page: Page) => page.getByLabel("Business name");
const phone = (page: Page) => page.getByLabel("Business phone", { exact: true });
const save = (page: Page) => page.getByRole("button", { name: "Save draft" });
const alert = (page: Page) => page.getByRole("alert").filter({ hasText: /Not saved|Nothing was changed/ });

async function open(page: Page, permitId: string) {
  await page.goto(`/admin/research/${permitId}`);
  await expect(name(page)).toBeEnabled();
}

async function saveNamed(page: Page, permitId: string, business: string) {
  await open(page, permitId);
  await name(page).fill(business);
  await save(page).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
}

test("an out-of-date save is refused with a message", async ({ page, context }) => {
  const id = await permit("1 Stale Rd", town());
  await signIn(page, email);
  await saveNamed(page, id, `${RUN} Stale`);

  const other = await context.newPage();
  await open(other, id);
  await page.getByLabel("Who to ask for").fill("Manager");
  await save(page).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();

  await other.getByLabel("Who to ask for").fill("Owner");
  await save(other).click();
  await expect(alert(other)).toContainText("Someone else changed this research");
  await expect(other.getByLabel("Who to ask for")).toHaveValue("Owner");
});

test("a duplicate is refused, and the existing lead can be opened", async ({ page }) => {
  const city = town();
  const first = await permit("200 North Court, Suite 4", city);
  const second = await permit("200 N Ct Ste 4", city);
  await signIn(page, email);
  await saveNamed(page, first, `${RUN} Duplicate`);

  await open(page, second);
  await name(page).fill(`${RUN} Duplicate`);
  await save(page).click();
  await expect(alert(page)).toContainText("already a lead for this business at this location");

  let asked = 0;
  page.on("dialog", (dialog) => {
    asked += 1;
    void dialog.accept();
  });
  await page.getByRole("link", { name: "Open that lead" }).click();
  await expect(page).toHaveURL(`/admin/research/${first}`);
  // Agreeing once is enough: no second prompt from the browser.
  expect(asked).toBe(1);
});

test("a correction can create a conflict, which is shown and can't be spread", async ({ page }) => {
  const city = town();
  const older = await permit("10 Older Rd", city);
  const newer = await permit("11 Newer Rd", city);
  await permit("11 Newer Rd, Suite 9", city);
  await signIn(page, email);
  await saveNamed(page, older, `${RUN} Conflict`);
  await saveNamed(page, newer, `${RUN} Conflict`);

  await page.goto(`/admin/permits/${newer}`);
  await page.getByRole("link", { name: "Correct permit" }).click();
  await page.getByLabel("Property address").fill("10 Older Road");
  await page.getByLabel("Reason for the correction").fill("Wrong street in the record.");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("Correction saved.")).toBeVisible();
  await expect(page.getByText("Possible duplicate lead")).toBeVisible();
  await expect(page.getByRole("region", { name: "Edit history" })).toContainText("Wrong street in the record.");

  await open(page, newer);
  await expect(page.getByText("This lead can't be qualified while both stand.")).toBeVisible();
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page), `conflict warning at ${width}`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("link", { name: "Open the other lead" }).click();
  await expect(page).toHaveURL(`/admin/research/${older}`);
  await expect(page.getByText("This is the older lead")).toBeVisible();
});

test("grouping onto another lead's location is refused", async ({ page }) => {
  const city = town();
  const first = await permit("30 Group Rd", city);
  const second = await permit("31 Group Rd", city);
  const spare = `${RUN}-spare`;
  await addPermit(spare, "31 Group Road, Suite 2", city);
  await signIn(page, email);
  await saveNamed(page, second, `${RUN} Grouping`);
  await saveNamed(page, first, `${RUN} Grouping`);

  // A correction moves the first lead into the second's building.
  const row = await serviceClient().from("permits").update({ address: "31 Group Rd" }).eq("id", first);
  expect(row.error).toBeNull();
  await open(page, first);
  await page.getByRole("button", { name: `Add ${spare} to this lead` }).click();
  await expect(alert(page)).toContainText("already a lead for this business");
});

test("a permit past research can't be researched", async ({ page }) => {
  const id = await permit("40 Closed Rd", town());
  await serviceClient().from("permits").update({ research_status: "not_relevant" }).eq("id", id);
  await signIn(page, email);
  await page.goto(`/admin/research/${id}`);
  await expect(page.getByRole("heading", { name: "Not relevant", exact: true })).toBeVisible();
  await expect(name(page)).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);

  // A removed permit offers nothing but its record.
  await serviceClient()
    .from("permits")
    .update({ research_status: "new", removed_at: new Date().toISOString() })
    .eq("id", id);
  await page.reload();
  await expect(page.getByText("This permit can't be researched")).toBeVisible();
  await expect(name(page)).toHaveCount(0);
  await page.getByRole("link", { name: "View the permit" }).click();
  await expect(page).toHaveURL(`/admin/permits/${id}`);
});

test("customers are refused every research screen", async ({ page }) => {
  const id = await permit("50 Private Rd", town());
  const customer = await signUpConfirmed({ full_name: "Flow Customer", company_name: `${RUN} Co` });
  users.push(customer.userId);
  await signIn(page, customer.email, "/dashboard");
  for (const path of ["/admin", "/admin/research", `/admin/research/${id}`, `/admin/permits/${id}`]) {
    await page.goto(path);
    await expect(page).toHaveURL("/no-access");
  }
});

test("evidence needs a name, and a rename hides the verified date", async ({ page }) => {
  const id = await permit("60 Rename Rd", town());
  await signIn(page, email);
  await open(page, id);
  const evidence = page.getByRole("checkbox", { name: /the evidence supports it/ });
  await page.getByLabel("Why this business may need cleaning").fill("Moving in.");
  await page.getByLabel("Evidence source", { exact: true }).selectOption("permit_record");
  await page.getByLabel("What the source says").fill("Fit-out.");
  await expect(evidence).toBeDisabled();
  await name(page).fill(`${RUN} Rename`);
  await evidence.check();
  await page.getByLabel("Square footage", { exact: true }).fill("900");
  await page.getByLabel("Source of square footage").selectOption("verified");
  await save(page).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();

  const date = page.getByText(/^Verified [A-Z][a-z]{2} /);
  await expect(date).toBeVisible();
  await name(page).fill(`${RUN} Renamed`);
  await expect(date).toBeHidden();
  await expect(evidence).not.toBeChecked();
  await name(page).fill(`${RUN} Rename`);
  await expect(date).toBeVisible();

  // Once a rename is saved, nothing comes back with the old name.
  await name(page).fill(`${RUN} Renamed`);
  await save(page).click();
  await expect(page.getByLabel("Source of square footage")).toHaveValue("estimate");
  await name(page).fill(`${RUN} Rename`);
  await expect(evidence).not.toBeChecked();
  await expect(date).toBeHidden();
});

test("leaving with unsaved changes asks first, however it is done", async ({ page }) => {
  const city = town();
  const id = await permit("70 Leave Rd", city);
  await signIn(page, email);
  const asked: string[] = [];
  let answer = false;
  page.on("dialog", (dialog) => {
    asked.push(dialog.type());
    void (answer ? dialog.accept() : dialog.dismiss());
  });

  const typeSomething = async () => {
    // Leaving whatever the last step left unsaved is agreed to; `answer` then applies again.
    const wanted = answer;
    answer = true;
    await page.goto("/admin/research");
    answer = wanted;
    await page.getByRole("link", { name: new RegExp(city) }).click();
    await expect(page).toHaveURL(`/admin/research/${id}`);
    await name(page).fill("Unsaved");
    asked.length = 0;
  };

  // A link, refused then accepted.
  await typeSomething();
  await page.getByRole("link", { name: "Permit page" }).click();
  expect(asked).toEqual(["confirm"]);
  await expect(name(page)).toHaveValue("Unsaved");
  answer = true;
  await page.getByRole("link", { name: "Permit page" }).click();
  await expect(page).toHaveURL(`/admin/permits/${id}`);
  expect(asked).toEqual(["confirm", "confirm"]);

  // The browser's Back button.
  answer = false;
  await typeSomething();
  // Refused, so there is no navigation for Playwright to wait for.
  await page.goBack({ timeout: 2000 }).catch(() => null);
  await expect.poll(() => asked).toEqual(["confirm"]);
  await expect(page).toHaveURL(`/admin/research/${id}`);
  await expect(name(page)).toHaveValue("Unsaved");
  answer = true;
  await name(page).fill("Unsaved again");
  await page.goBack();
  await expect(page).toHaveURL("/admin/research");
  expect(asked).toEqual(["confirm", "confirm"]);

  // A reload uses the browser's own prompt.
  answer = false;
  await typeSomething();
  await page.evaluate(() => setTimeout(() => location.reload(), 0));
  await expect.poll(() => asked).toEqual(["beforeunload"]);
  await expect(name(page)).toHaveValue("Unsaved");

  // The phone's section menu.
  await page.setViewportSize({ width: 390, height: 900 });
  await typeSomething();
  const menu = page.getByLabel("Go to section");
  await menu.selectOption("/admin/permits");
  expect(asked).toEqual(["confirm"]);
  await expect(menu).toHaveValue("/admin/research");
  await expect(name(page)).toHaveValue("Unsaved");
  answer = true;
  await menu.selectOption("/admin/permits");
  await expect(page).toHaveURL("/admin/permits");

  // Logging out says what will be lost.
  await typeSomething();
  await page.getByRole("button", { name: "Log out" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Your unsaved changes will be lost.");
  await dialog.getByRole("button", { name: "Stay signed in" }).click();
  await expect(name(page)).toHaveValue("Unsaved");

  // With nothing to lose, nothing is asked.
  await open(page, id);
  // Count only what is asked once there is nothing unsaved.
  asked.length = 0;
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("alertdialog")).not.toContainText("unsaved");
  await page.getByRole("button", { name: "Stay signed in" }).click();
  await menu.selectOption("/admin/permits");
  await expect(page).toHaveURL("/admin/permits");
  expect(asked).toEqual([]);
});

test("the form and checklist follow the design at each width", async ({ page }) => {
  const id = await permit("80 Layout Rd", town());
  await signIn(page, email);
  const box = async (locator: ReturnType<Page["locator"]>) => (await locator.boundingBox())!;
  const email_ = page.getByLabel("Business email", { exact: true });
  const qualify = page.getByRole("button", { name: "Qualify lead" });

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, id);
    expect(await overflow(page), `${width}`).toBeLessThanOrEqual(0);
    await expect(qualify).toBeDisabled();
    expect((await box(qualify)).y).toBeLessThan((await box(save(page))).y);
    const side = width > 390;
    for (const [left, right] of [
      [name(page), page.getByLabel("Business type")],
      [phone(page), email_],
      [page.getByLabel("Evidence source", { exact: true }), page.getByLabel("What the source says")],
    ]) {
      const [a, b] = [await box(left), await box(right)];
      if (side) expect(Math.abs(a.y - b.y), `side by side at ${width}`).toBeLessThan(2);
      else expect(b.y, `stacked at ${width}`).toBeGreaterThan(a.y);
    }
  }

  // One slot per requirement, in the order listed.
  const slots = page.locator("[data-met]");
  await expect(slots).toHaveCount(9);
  const rows = page.getByRole("complementary", { name: "Qualification checklist" }).getByRole("listitem");
  for (let i = 0; i < 9; i += 1) {
    const met = (await rows.nth(i).innerText()).includes(", met") ? "true" : "false";
    await expect(slots.nth(i)).toHaveAttribute("data-met", met);
  }
});
