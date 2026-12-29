import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { runResearch } from "../../src/lib/enrichment/pipeline";
import { addPermit, makeAdmin, overflow, signIn } from "../helpers/browser";
import { cleanUp, retirePermits, serviceClient, signUpConfirmed } from "../helpers/supabase";

// Every business and number here is made up.
const RUN = `AUTO-${Date.now()}`;
const HOUSE = 10_000 + (Date.now() % 80_000);
const users: string[] = [];
let admin: { id: string; email: string };

const listing = (name: string, suite: number, phone: string) => ({
  recordId: `${RUN}-${name}`,
  origin: "meta",
  license: "CDLA-Permissive-2.0",
  name,
  street: `${HOUSE} Pretend Parkway Suite ${suite}`,
  city: "Ashburn",
  zip: "",
  category: "health_care/outpatient_care_facility/dental_clinic",
  served: "medical",
  phone,
  website: "https://a-very-long-made-up-practice-name.example/locations/ashburn-pretend-parkway",
  email: "",
  updatedOn: "2026-01-01",
});

test.beforeAll(async () => {
  admin = await makeAdmin("auto");
  users.push(admin.id);
  await addPermit(`${RUN}-1`, `${HOUSE} Pretend Parkway Suite 10`, "Ashburn");
  await addPermit(`${RUN}-2`, `${HOUSE} Pretend Parkway Suite 20`, "Ashburn");
  const rows = [
    listing("Pretend Harbor Dental", 10, "703-555-0177"),
    listing("Invented Smiles", 20, "703-555-0178"),
    listing("Fabricated Orthodontics Of The Longest Possible Name Partners", 20, "703-555-0179"),
  ];
  const service = serviceClient();
  const loaded = await service.rpc("load_source_snapshot", {
    p_provider: "overture", p_release: "test", p_license: "test", p_raw_count: rows.length, p_rows: rows, p_force: true,
    p_checksum: createHash("sha256").update(RUN).digest("hex"),
  });
  if (loaded.error) throw loaded.error;
  await runResearch(service, { today: "2026-03-01" });
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

const fits = async (page: Page, name: string) => {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page), `${name} at ${width}`).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png`, fullPage: true });
  }
};

test("an admin reads the results, settles a conflict and records what was published", async ({ page }) => {
  await signIn(page, admin.email);
  await page.getByRole("navigation").getByRole("link", { name: /Auto research/ }).first().click();
  await expect(page.getByRole("heading", { name: "Auto research", level: 1 })).toBeVisible();

  await page.getByRole("link", { name: /^Check the tenant/ }).click();
  const row = page.getByRole("row").filter({ hasText: `${RUN}-1` });
  await expect(row).toContainText("Pretend Harbor Dental");
  await expect(row).toContainText("703-555-0177");
  await fits(page, "auto-list");

  await row.getByRole("link", { name: /Pretend Parkway/ }).press("Enter");
  await expect(page.getByText("No person has confirmed the business, and no contact here is verified.")).toBeVisible();
  await expect(page.getByText("Published phone, not verified").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Overture Maps places" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Add to verification list" }).click();
  await expect(page.getByText("Done.")).toBeVisible();
  await fits(page, "auto-detail");

  // The business was only proposed. Once an admin confirms it, its published phone can be recorded.
  const service = serviceClient();
  await page.getByRole("link", { name: "Open lead research" }).click();
  await expect(page.getByText("Pretend Harbor Dental").first()).toBeVisible();
  const permit = await service.from("permits").select("id").eq("permit_number", `${RUN}-1`).single();
  const candidate = await service.from("business_candidates").select("*").eq("permit_id", permit.data!.id).single();
  expect(candidate.data!.status).toBe("proposed");

  await expect(page.getByRole("button", { name: /^Record published contacts/ })).toHaveCount(0);
  await page.goto(`/admin/research/${permit.data!.id}`);
  await page.getByRole("button", { name: "Confirm Pretend Harbor Dental" }).click();
  const dialog = page.getByRole("dialog").or(page.getByRole("alertdialog"));
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(dialog).toBeHidden();
  await page.goto(`/admin/auto-research/${permit.data!.id}`);
  await page.getByRole("button", { name: "Record published contacts: Pretend Harbor Dental" }).click();
  await expect(page.getByText("Done.")).toBeVisible();
  const contacts = await service.from("business_contacts").select("kind, value, flag").eq("business_id", candidate.data!.business_id);
  expect(contacts.data).toEqual([{ kind: "phone", value: "703-555-0177", flag: "none" }]);

  await page.goto("/admin/auto-research?view=conflicts");
  await page.getByRole("row").filter({ hasText: `${RUN}-2` }).getByRole("link").click();
  const chosen = page.getByRole("button", { name: "List as a possible business: Invented Smiles" });
  await chosen.click();
  await expect(page.getByText("Listed for this permit.")).toBeVisible({ timeout: 10_000 });
  const second = await service.from("permits").select("id").eq("permit_number", `${RUN}-2`).single();
  const listed = await service.from("business_candidates").select("status").eq("permit_id", second.data!.id);
  expect(listed.data).toEqual([{ status: "proposed" }]);
  await fits(page, "auto-conflict");

  await page.goto("/admin/auto-research?view=check");
  await page.getByRole("button", { name: "Research again" }).click();
  await expect(page.getByText("Done.")).toBeVisible({ timeout: 60_000 });

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV" }).click();
  const csv = readFileSync(await (await download).path(), "utf8");
  expect(csv).toContain(`${RUN}-1`);
  expect(csv).toContain("Published phone (not verified)");
});

test("a customer can't open the results or export them", async ({ page }) => {
  const customer = await signUpConfirmed({ full_name: "Auto Owner", company_name: `${RUN} Cleaning` });
  users.push(customer.userId);
  await signIn(page, (await serviceClient().auth.admin.getUserById(customer.userId)).data.user!.email!, "/dashboard");
  await page.goto("/admin/auto-research");
  await expect(page).not.toHaveURL(/auto-research/);
  const response = await page.request.get("/admin/auto-research/export");
  expect(await response.text()).not.toContain(RUN);
});
