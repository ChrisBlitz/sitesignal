import { expect, test, type Page } from "@playwright/test";
import { signIn } from "../helpers/browser";
import { leadVersion, qualifiedLead, sendReport, subscribedCompany } from "../helpers/sent-lead";
import { cleanUp, createAdmin, retirePermits, serviceClient } from "../helpers/supabase";

const RUN = `OV-${Date.now()}`;
const users: string[] = [];
let customer: Awaited<ReturnType<typeof subscribedCompany>>;
let stranger: Awaited<ReturnType<typeof subscribedCompany>>;
let report: string;
let admin: Awaited<ReturnType<typeof createAdmin>>;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
  customer = await subscribedCompany(`${RUN} Cleaning`, users);
  stranger = await subscribedCompany(`${RUN} Stranger`, users);
  const leads = [];
  for (const [i, name] of ["Medical Associates", "Dental Studio", "Pediatrics"].entries()) {
    leads.push((await qualifiedLead(admin, `${RUN}-${i}`, `${name} ${RUN}`)).id);
  }
  report = await sendReport(admin, leads, customer.id, "Start with the medical office.");
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

const fits = async (page: Page) => {
  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(over, `sideways scroll at ${width}`).toBeLessThanOrEqual(0);
  }
};

test("the overview shows the period, the guarantee and the latest work", async ({ page }) => {
  await signIn(page, customer.email, "/dashboard");
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), Dana\.$/ })).toBeVisible();
  await expect(page.getByText("Subscription active")).toBeVisible();
  await expect(page.getByText("3 of 6 guaranteed leads delivered")).toBeVisible();
  await expect(page.getByText("3 more to meet this period's guarantee")).toBeVisible();
  await expect(page.getByRole("table", { name: "Recent leads" }).getByRole("row")).toHaveCount(4);
  await expect(page.getByRole("link", { name: /Report 1/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Contact 3 new leads" })).toBeVisible();
  await shot(page, "overview");
  await fits(page);
});

test("a report opens with its leads and can be printed", async ({ page }) => {
  await signIn(page, customer.email, "/dashboard");
  await page.goto("/reports");
  const table = page.getByRole("table", { name: "Your reports" });
  await expect(table).toContainText("3 of 6");
  await expect(table).toContainText("Delivered");
  await shot(page, "customer-reports");
  await fits(page);

  await table.getByRole("link", { name: /Report 1/ }).click();
  await expect(page.getByText("Start with the medical office.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeVisible();
  await shot(page, "customer-report");
  await fits(page);

  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeHidden();
  await expect(page.getByText("Start with the medical office.")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/report-print.png` });
});

test("a lead found incorrect is labelled in the report and no longer counts", async ({ page }) => {
  const assignment = (await customer.client.rpc("my_leads")).data![0];
  const { data } = await serviceClient()
    .from("lead_assignments")
    .select("lead_id")
    .eq("id", assignment.id)
    .single();
  const marked = await admin.client.rpc("mark_lead_incorrect", {
    p_lead_id: data!.lead_id,
    p_version: await leadVersion(data!.lead_id),
    p_reason: "Internal only",
  });
  expect(marked.error).toBeNull();

  await signIn(page, customer.email, "/dashboard");
  await page.goto(`/reports/${report}`);
  await expect(page.getByText("Incorrect. It no longer counts")).toBeVisible();
  await expect(page.getByText("Internal only")).toHaveCount(0);
  await page.goto("/dashboard");
  await expect(page.getByText("2 of 6 guaranteed leads delivered")).toBeVisible();
});

test("another company sees an empty account and not this report", async ({ page }) => {
  await signIn(page, stranger.email, "/dashboard");
  await page.goto("/dashboard");
  await expect(page.getByText("Your first leads are on the way")).toBeVisible();
  await shot(page, "overview-empty");
  await page.goto("/reports");
  await expect(page.getByText("No reports yet")).toBeVisible();
  await page.goto(`/reports/${report}`);
  await expect(page.getByRole("heading", { name: "Report 1" })).toHaveCount(0);
  await expect(page.getByText("Start with the medical office.")).toHaveCount(0);
});

test("a customer can change their name", async ({ page }) => {
  await signIn(page, customer.email, "/dashboard");
  await page.goto("/account");
  await expect(page.getByLabel("Email")).toHaveValue(customer.email);
  await page.getByLabel("Name").fill("   ");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Enter your name.")).toBeVisible();
  await page.getByLabel("Name").fill("Robin Owner");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await shot(page, "account");
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), Robin\.$/ })).toBeVisible();
});
