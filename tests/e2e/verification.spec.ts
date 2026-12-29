import { expect, test } from "@playwright/test";
import { addPermit, makeAdmin, overflow, signIn } from "../helpers/browser";
import { cleanUp, retirePermits } from "../helpers/supabase";

// Every business and number here is made up.
const RUN = `VFY-${Date.now()}`;
const users: string[] = [];
let admin: { id: string; email: string };

test.beforeAll(async () => {
  admin = await makeAdmin("verification");
  users.push(admin.id);
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

test("an admin queues a permit, records what a person said and judges its value", async ({ page }) => {
  const permitId = await addPermit(`${RUN}-1`, `12 ${RUN} Way Suite 4`, "Ashburn");
  await signIn(page, admin.email);
  await page.goto("/admin/verification");

  await page.getByRole("button", { name: "Add permits" }).click();
  await page.getByLabel("Permit numbers").fill(`${RUN}-1`);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const card = page.getByRole("article", { name: `permit ${RUN}-1` });
  await expect(card).toContainText("Not started");

  await card.getByRole("link", { name: "No business name yet" }).click();
  await expect(page).toHaveURL(`/admin/verification/${permitId}`);
  await expect(page.getByText("Not yet verified")).toHaveCount(6);

  // A listing can't confirm anything.
  await page.getByRole("button", { name: "Record business identity" }).click();
  await page.getByLabel("Result").selectOption("confirmed");
  await page.getByLabel("How you checked").selectOption("public_source");
  await page.getByLabel("Business name given").fill("Fictional Test Dental");
  await page.getByLabel("Link to the source").fill("https://example.com/listing");
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("A website or listing can't confirm anything");

  await page.getByLabel("Result").selectOption("confirmed");
  await page.getByLabel("How you checked").selectOption("phone_conversation");
  await page.getByLabel("Role of the person who answered").fill("Front desk");
  await page.getByLabel("Business name given").fill("Fictional Test Dental");
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fictional Test Dental");
  await expect(page.getByText("Business confirmed")).toBeVisible();

  await page.getByRole("button", { name: "Assess value" }).click();
  await page.getByLabel("Medical-office cleaning").check();
  await page.getByLabel("What this rests on").fill("Exam rooms in the permit.");
  await page.getByRole("button", { name: "Save assessment" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(page.getByRole("region", { name: "Value to a cleaning company" })).toContainText("Exam rooms in the permit.");

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.goto("/admin/verification");
  await expect(card).toContainText("Business confirmed");
  await expect(card).toContainText("Not qualified");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
