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
const RUN = `IMP-${Date.now()}`;
const email = uniqueEmail("import-admin");
let adminId: string;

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

const header =
  "permit_number,address,city,county,project_type,issue_date,issuing_authority,source_url,description";
const row = (number: string, type = "Tenant improvement") =>
  `${number},"18 Belfry Commons, Suite 101",Ashburn,Loudoun,${type},2026-02-24,Loudoun County,https://records.example.com/1,Automated test record.`;
const csv = (...rows: string[]) => ({
  name: "permits.csv",
  mimeType: "text/csv",
  buffer: Buffer.from([header, ...rows].join("\n")),
});
const count = async () =>
  (await serviceClient().from("permits").select("id").like("permit_number", `${RUN}%`)).data!.length;
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

test("an admin previews a file, imports the good rows and sees what was skipped", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/permits");
  await page.getByRole("link", { name: "Import permits" }).first().click();
  await page.getByRole("link", { name: "CSV file" }).click();
  const file = page.getByLabel("CSV file");

  await file.setInputFiles({ name: "bad.csv", mimeType: "text/csv", buffer: Buffer.from("a,b\n1,2") });
  await expect(page.getByRole("alert").filter({ hasText: "Missing columns" })).toBeVisible();

  const mixed = csv(row(`${RUN}-1`), row(`${RUN}-2`, "Demolition"), row(`${RUN}-1`), row(`${RUN}-3`));
  await file.setInputFiles(mixed);
  await expect(page.getByText("2 will import, 2 will be skipped.")).toBeVisible();
  await expect(page.getByText('Unknown project type "Demolition".')).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Same permit as row 2." })).toContainText(
    "Skipped: duplicate",
  );
  expect(await count()).toBe(0);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await shot(page, `preview-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.getByRole("button", { name: "Import 2 permits" }).click();
  await expect(page.getByText("2 imported, 2 skipped, 0 failed.")).toBeVisible();
  expect(await count()).toBe(2);
  await shot(page, "done-1440");

  await page.getByRole("button", { name: "Import another file" }).click();
  await file.setInputFiles(mixed);
  await expect(page.getByText("0 will import, 4 will be skipped.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import 0 permits" })).toBeDisabled();
});

test("a row added by someone else after the preview is reported, not counted", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/permits/import?type=csv");
  await page.getByLabel("CSV file").setInputFiles(csv(row(`${RUN}-4`), row(`${RUN}-5`)));
  await expect(page.getByText("2 will import, 0 will be skipped.")).toBeVisible();

  const service = serviceClient();
  const county = await service.from("counties").select("id").eq("name", "Loudoun").single();
  await service.from("permits").insert({
    permit_number: `${RUN}-4`,
    issuing_authority_id: (await loudounAuthority()).id,
    address: "1 Other Way",
    city: "Ashburn",
    county_id: county.data!.id,
    project_type: "change_of_use",
    issue_date: "2026-02-24",
    description: "Added first.",
    source_url: "https://records.example.com/4",
  });

  await page.getByRole("button", { name: "Import 2 permits" }).click();
  await expect(page.getByText("1 imported, 1 skipped, 0 failed.")).toBeVisible();
  await expect(page.getByText("Already added.")).toBeVisible();
});

test("editing a New permit is validated and recorded", async ({ page }) => {
  await signIn(page);
  await page.goto(`/admin/permits?q=${RUN}-3`);
  await page.getByRole("link", { name: `${RUN}-3` }).click();
  await expect(page.getByText("No changes since it was added.")).toBeVisible();

  await page.getByRole("link", { name: "Edit permit" }).click();
  await expect(page.getByLabel("City")).toHaveValue("Ashburn");
  await page.getByLabel("Permit number").fill(`${RUN}-1`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "already added" })).toBeVisible();

  await page.getByLabel("Permit number").fill(`${RUN}-3`);
  await page.getByLabel("Issue date").fill("2999-01-01");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("The issue date can't be in the future.")).toBeVisible();

  await page.getByLabel("Issue date").fill("2026-02-20");
  await page.getByLabel("City").fill("Leesburg");
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await shot(page, `edit-${width}`);
  }
  await page.getByRole("button", { name: "Save changes" }).click();

  await expect(page.getByRole("status").first()).toHaveText("Changes saved.");
  const history = page.getByRole("region", { name: "Edit history" });
  await expect(history).toContainText(email);
  await expect(history).toContainText("Ashburn");
  await expect(history).toContainText("Leesburg");
  await expect(history).toContainText("Feb 24, 2026");
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await shot(page, `history-${width}`);
  }
});

test("a second editor can't silently overwrite the first", async ({ page, context }) => {
  await signIn(page);
  await page.goto(`/admin/permits?q=${RUN}-3`);
  await page.getByRole("link", { name: `${RUN}-3` }).click();
  await page.getByRole("link", { name: "Edit permit" }).click();
  await expect(page.getByLabel("City")).toHaveValue("Leesburg");

  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByLabel("City").fill("Purcellville");
  await other.getByRole("button", { name: "Save changes" }).click();
  await expect(other.getByRole("status").first()).toHaveText("Changes saved.");

  await page.getByLabel("City").fill("Hamilton");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Not saved." })).toBeVisible();
});

test("a permit past New can only be corrected, with a reason", async ({ page }) => {
  const permit = await serviceClient()
    .from("permits")
    .update({ research_status: "in_research" })
    .eq("permit_number", `${RUN}-3`)
    .select("id")
    .single();
  await signIn(page);
  await page.goto(`/admin/permits/${permit.data!.id}`);
  await expect(page.getByRole("link", { name: "Edit permit" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove imported permit" })).toHaveCount(0);
  await page.getByRole("link", { name: "Correct permit" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Correct permit");

  await page.getByLabel("City").fill("Hamilton");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Say why" })).toBeVisible();

  await page.getByLabel("Reason for the correction").fill("The public record says Hamilton.");
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await shot(page, `correct-${width}`);
  }
  await page.getByRole("button", { name: "Save correction" }).click();

  await expect(page.getByRole("status").first()).toHaveText("Correction saved.");
  const history = page.getByRole("region", { name: "Edit history" });
  await expect(history).toContainText("Correction: The public record says Hamilton.");
  await expect(history).toContainText("Purcellville");
  await shot(page, "corrected-1440");
});

test("an import's still-New permits can be removed with a reason, then imported again", async ({
  page,
}) => {
  const name = `${RUN}-removal.csv`;
  const file = { ...csv(row(`${RUN}-r1`), row(`${RUN}-r2`)), name };
  await signIn(page);
  await page.goto("/admin/permits/import?type=csv");
  await page.getByLabel("CSV file").setInputFiles(file);
  await page.getByRole("button", { name: "Import 2 permits" }).click();
  await expect(page.getByText("2 imported, 0 skipped, 0 failed.")).toBeVisible();

  // One from its own page.
  await page.goto(`/admin/permits?q=${RUN}-r1`);
  await page.getByRole("link", { name: `${RUN}-r1` }).click();
  await page.getByRole("button", { name: "Remove imported permit" }).click();
  await expect(page.getByRole("button", { name: "Confirm removal" })).toBeDisabled();
  await page.getByLabel("Reason for removing").fill("Wrong suite in the file.");
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await expect(page.getByText("This imported permit was removed on")).toBeVisible();
  await expect(page.getByRole("region", { name: "Edit history" })).toContainText(
    "Removal: Wrong suite in the file.",
  );
  await expect(page.getByRole("link", { name: "Edit permit" })).toHaveCount(0);

  // The rest from the list of imports.
  await page.goto("/admin/permits/import?type=csv");
  await page.getByRole("link", { name: "Past imports" }).click();
  const entry = page.getByRole("listitem").filter({ hasText: name });
  await expect(entry).toContainText(email);
  await expect(entry).toContainText("2 imported, 0 duplicate");
  await entry.getByRole("button", { name: "Remove 1 still-new permit" }).click();
  await entry.getByLabel("Reason for removing").fill("Importing a corrected file.");
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await shot(page, `imports-${width}`);
  }
  await entry.getByRole("button", { name: "Confirm removal" }).click();
  await expect(entry).toContainText("Removed 1 permit.");
  await expect(entry).toContainText("Nothing left to remove.");
  // The refreshed list must not take the message with it.
  await page.waitForTimeout(1500);
  await expect(entry.getByRole("status")).toHaveText("Removed 1 permit.");
  const rows = await serviceClient().from("permits").select("removed_at").like("permit_number", `${RUN}-r%`);
  expect(rows.data?.map((row) => row.removed_at !== null)).toEqual([true, true]);

  await page.goto(`/admin/permits?q=${RUN}-r`);
  await expect(page.getByText("No permits match")).toBeVisible();
  await page.goto("/admin/permits/import?type=csv");
  await page.getByLabel("CSV file").setInputFiles(file);
  await expect(page.getByText("2 will import, 0 will be skipped.")).toBeVisible();
});

test("a signed-out visitor cannot open the import screen", async ({ page }) => {
  await page.goto("/admin/permits/import?type=csv");
  await expect(page).toHaveURL("/login");
});
