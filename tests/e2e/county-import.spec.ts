import { expect, test, type Page } from "@playwright/test";
import { makeAdmin, overflow, signIn } from "../helpers/browser";
import { cleanUp, retirePermits, serviceClient } from "../helpers/supabase";
import { countyReport, countyRow } from "../helpers/xlsx";

// Made-up county rows in a throwaway local database.
const RUN = `CTYB-${Date.now()}`;
let admin: { id: string; email: string };

test.beforeAll(async () => {
  admin = await makeAdmin("county-admin");
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp([admin.id]);
});

const workbook = (name: string, ...rows: ReturnType<typeof countyRow>[]) => ({
  name,
  mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  buffer: countyReport(...rows),
});
const shots = async (page: Page, name: string) => {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png`, fullPage: true });
  }
};

test("an admin imports a county report, then reviews a change in a later one", async ({ page }) => {
  await signIn(page, admin.email);
  await page.goto("/admin/permits/import");
  await page.getByRole("link", { name: "County report" }).click();
  const file = page.getByLabel("County report", { exact: true });
  await expect(file).toBeDisabled();
  await page.getByLabel("County's link to this file").fill("https://records.example.com/report");

  await file.setInputFiles({ name: "notes.xlsx", mimeType: "text/plain", buffer: Buffer.from("not a workbook") });
  await expect(page.getByRole("alert").filter({ hasText: "isn't a readable Excel file" })).toBeVisible();

  const first = workbook(
    `${RUN}-first.xlsx`,
    countyRow(`${RUN}-1`, { "Permit Work Class": "Occupancy Only" }),
    countyRow(`${RUN}-2`, { "Permit Description": "" }),
    countyRow(`${RUN}-3`, { "Permit Type": "Building (Residential)" }),
  );
  await file.setInputFiles(first);
  await expect(page.getByText("1 will import, 0 changed by the county, 1 will be skipped, 1 left out.")).toBeVisible();
  await shots(page, "county-preview");
  await page.getByRole("button", { name: "Import 1 permit" }).click();
  await expect(page.getByText("1 imported, 0 flagged for review, 1 skipped, 1 left out, 0 failed.")).toBeVisible();

  await page.getByRole("button", { name: "Import another file" }).click();
  await file.setInputFiles(
    workbook(`${RUN}-later.xlsx`, countyRow(`${RUN}-1`, { "Permit Work Class": "Alteration" })),
  );
  await expect(page.getByText("0 will import, 1 changed by the county")).toBeVisible();
  await page.getByRole("button", { name: "Import 0 permits and flag 1" }).click();
  await page.getByRole("link", { name: "Review county changes" }).click();

  const item = page.getByRole("listitem").filter({ hasText: `${RUN}-1` });
  await expect(item).toContainText("Occupancy Only");
  await expect(item).toContainText("Alteration");
  await shots(page, "county-changes");

  await item.getByRole("link").click();
  await expect(page.getByText("Occupancy only", { exact: true })).toBeVisible();
  await expect(page.getByText("Needs review: the county's row changed.")).toBeVisible();
  await page.getByText("Original county row").last().click();
  await expect(page.getByText("000000000001").last()).toBeVisible();
  // In the county's order, not the database's.
  await expect(page.getByRole("group").last().locator("dt").first()).toHaveText("Permit Number");
  await shots(page, "county-permit");
  await page.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(page.getByText(`Change reviewed by ${admin.email}`)).toBeVisible();

  const kept = await serviceClient().from("permits").select("project_type").eq("permit_number", `${RUN}-1`).single();
  expect(kept.data?.project_type).toBe("occupancy_only");

  await page.goto("/admin/permits/imports");
  await expect(page.getByRole("listitem").filter({ hasText: `${RUN}-first.xlsx` })).toContainText("1 left out");
});
