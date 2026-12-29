import { expect, test, type Page } from "@playwright/test";
import { addPermit, makeAdmin, overflow, signIn } from "../helpers/browser";
import { cleanUp, retirePermits, serviceClient, signUpConfirmed } from "../helpers/supabase";

// Made-up permits, businesses and numbers.
const RUN = `COE-${Date.now()}`;
const NAME = `${RUN} Quillfeather Dental`;
const users: string[] = [];
let email: string;
let permitId: string;
let otherId: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const admin = await makeAdmin("contacts-admin");
  users.push(admin.id);
  email = admin.email;
  permitId = await addPermit(`${RUN}-one`, `1 ${RUN} Way Suite 4`, "Ashburn", "2026-12-20");
  otherId = await addPermit(`${RUN}-two`, `2 ${RUN} Way`, "Ashburn", "2026-12-21");
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

const panel = (page: Page) => page.getByRole("region", { name: "Business identity" });
const dialog = (page: Page) => page.getByRole("alertdialog");

async function shot(page: Page, name: string) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/m22-${name}.png`, fullPage: true });
}

async function confirmOwner(page: Page, id: string, name: string) {
  await page.goto(`/admin/research/${id}`);
  await panel(page).getByRole("button", { name: "Add a business" }).click();
  await dialog(page).getByLabel("Business name, if new").fill(name);
  await dialog(page).getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await panel(page).getByRole("button", { name: `Confirm ${name}` }).click();
  await dialog(page).getByLabel("Who they are here").selectOption("owner");
  await dialog(page).getByRole("button", { name: "Confirm" }).click();
  await expect(dialog(page)).toBeHidden();
}

test("a contact is recorded, used on the lead, rejected and erased", async ({ page }) => {
  await signIn(page, email);
  await confirmOwner(page, permitId, NAME);
  await panel(page).getByRole("button", { name: `Add contact for ${NAME}` }).click();
  await dialog(page).getByRole("button", { name: "Save contact" }).click();
  await expect(dialog(page)).toContainText("Check the fields marked below");
  await dialog(page).getByLabel("Number, address or person's name").fill("703-555-0121");
  await dialog(page).getByLabel("Link").fill("https://quillfeather.example.com/contact");
  await dialog(page).getByRole("button", { name: "Save contact" }).click();
  await expect(dialog(page)).toBeHidden();

  const contacts = panel(page).getByRole("list", { name: `Contacts for ${NAME}` });
  await expect(contacts).toContainText("Source-supported");
  await contacts.getByRole("button", { name: "Use on lead: 703-555-0121" }).click();
  await expect(page.getByLabel("Business phone")).toHaveValue("703-555-0121");
  await expect(page.getByLabel("Phone status")).toHaveValue("not_researched");
  await shot(page, "panel-1440");

  await contacts.getByRole("button", { name: "Flag 703-555-0121" }).click();
  await dialog(page).getByLabel("Mark as").selectOption("rejected");
  await dialog(page).getByLabel("Why").fill("Another business's number.");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(contacts).toContainText("Rejected");
  await expect(contacts.getByRole("button", { name: /^Use on lead/ })).toHaveCount(0);

  await contacts.getByRole("button", { name: "Erase 703-555-0121" }).click();
  await dialog(page).getByRole("button", { name: "Erase" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(panel(page)).toContainText("No contact recorded yet.");
  await expect(panel(page)).not.toContainText("703-555-0121");
});

test("the queue moves on to the next business and drops one with nothing found", async ({ page }) => {
  await signIn(page, email);
  await confirmOwner(page, otherId, `${RUN} Bramblewick`);
  await page.goto("/admin/research/contacts");
  const queue = page.getByRole("main");
  await expect(queue.getByRole("link", { name: NAME })).toBeVisible();
  await shot(page, "queue-1440");
  await queue.getByRole("link", { name: NAME }).click();
  await panel(page).getByRole("button", { name: /^Nothing found/ }).click();
  await expect(panel(page)).toContainText("nothing found. Look again on");
  await panel(page).getByRole("link", { name: /^Next business to research/ }).click();
  await expect(page).not.toHaveURL(new RegExp(permitId));
  await page.goto("/admin/research/contacts");
  await expect(queue.getByRole("link", { name: NAME })).toHaveCount(0);
});

test("the screens fit every width", async ({ page }) => {
  await signIn(page, email);
  const added = await serviceClient().from("business_contacts").select("id").limit(1);
  expect(added.error).toBeNull();
  await page.goto(`/admin/research/${otherId}`);
  await panel(page).getByRole("button", { name: /^Add contact/ }).click();
  await dialog(page).getByLabel("Number, address or person's name").fill("front-desk@quillfeather-and-bramblewick.example.com");
  await dialog(page).getByLabel("What it is").selectOption("email");
  await dialog(page).getByLabel("Link").fill(`https://long.example.com/${"contact-us/".repeat(8)}`);
  await dialog(page).getByRole("button", { name: "Save contact" }).click();
  await expect(dialog(page)).toBeHidden();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path] of [
      ["panel", `/admin/research/${otherId}`],
      ["queue", "/admin/research/contacts"],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(page), `${path} at ${width}`).toBeLessThanOrEqual(0);
      if (width === 390) await shot(page, `${name}-${width}`);
    }
    await page.goto(`/admin/research/${otherId}`);
    await panel(page).getByRole("button", { name: /^Add contact/ }).click();
    expect(await overflow(page), `dialog at ${width}`).toBeLessThanOrEqual(0);
    if (width === 390) await shot(page, "dialog-390");
    await page.keyboard.press("Escape");
  }
});

test("a customer can't open the contact queue", async ({ page }) => {
  const customer = await signUpConfirmed({ full_name: "Casey", company_name: `${RUN} Cleaning` });
  users.push(customer.userId);
  await signIn(page, customer.email, "/dashboard");
  await page.goto("/admin/research/contacts");
  await expect(page).toHaveURL("/no-access");
});
