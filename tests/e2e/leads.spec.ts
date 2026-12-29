import { expect, test } from "@playwright/test";
import { ownerUpdate } from "../helpers/database";
import { addPermit, overflow, signIn } from "../helpers/browser";
import {
  cleanUp,
  completeDraft,
  createAdmin,
  retirePermits,
  saveSettings,
  serviceClient,
  signUpConfirmed,
  subscribe,
} from "../helpers/supabase";

const service = serviceClient();
const RUN = `CLE-${Date.now()}`;
const users: string[] = [];
let api: Awaited<ReturnType<typeof createAdmin>>;
let next = 0;

test.beforeAll(async () => {
  api = await createAdmin();
  users.push(api.userId);
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

async function company() {
  const account = await signUpConfirmed({
    full_name: "Dana Owner",
    company_name: `${RUN} Cleaning ${next++}`,
  });
  users.push(account.userId);
  const saved = await saveSettings(account.client, { p_specialties: ["office", "medical"] });
  if (saved.error) throw saved.error;
  const { data } = await account.client.from("companies").select("id").single();
  await subscribe(data!.id);
  return { ...account, id: data!.id };
}

/** Qualifies a lead, assigns it and marks it sent, as reports will from M15. */
async function sentLead(companyId: string, name: string) {
  const n = next++;
  const permitId = await addPermit(`${RUN}-${n}`, `${n} ${RUN} Drive`, "Ashburn");
  const saved = await api.client.rpc("save_research", {
    p_permit_id: permitId,
    p_version: null as never,
    p_values: {
      ...completeDraft(name),
      details: { openingWindow: { value: "February 2027", source: "estimate" } },
    },
  });
  if (saved.error) throw saved.error;
  const id = (saved.data as { leadId: string }).leadId;
  const version = async () =>
    (await service.from("leads").select("updated_at").eq("id", id).single()).data!.updated_at;
  await api.client.rpc("qualify_lead", { p_lead_id: id, p_version: await version() });
  const assigned = await api.client.rpc("assign_lead", {
    p_lead_id: id,
    p_company_id: companyId,
    p_version: await version(),
  });
  expect(assigned.data).toBe("assigned");
  expect(
    ownerUpdate(
      "lead_assignments",
      { delivered_at: new Date().toISOString() },
      { lead_id: id, company_id: companyId },
    ).error,
  ).toBeNull();
  return { id, version, permitId };
}

test("a company with nothing sent is told its leads are coming", async ({ page }) => {
  const account = await company();
  await signIn(page, account.email, "/dashboard");
  await page.goto("/leads");
  await expect(page.getByText("None yet")).toBeVisible();
  await expect(page.getByText("Your first leads are on the way")).toBeVisible();
});

test("leads are listed, searched, filtered and opened", async ({ page }) => {
  const account = await company();
  await sentLead(account.id, `${RUN} Alpha Dental`);
  await sentLead(account.id, `${RUN} Beta Physio`);
  await signIn(page, account.email, "/dashboard");
  await page.getByRole("link", { name: "See your 2 leads" }).click();

  const table = page.getByRole("table", { name: "Your leads" });
  await expect(page.getByRole("status")).toContainText("2 leads since");
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table).toContainText("Ashburn, Loudoun");

  const search = page.getByRole("searchbox");
  await search.fill("beta");
  await expect(page.getByRole("status")).toHaveText("1 matching lead");
  await expect(table).not.toContainText("Alpha");
  await search.fill("nothing like it");
  await expect(page.getByText("No leads match")).toBeVisible();
  await page.getByRole("link", { name: "Clear search and filters" }).click();
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(search).toHaveValue("");
  await page.getByLabel("Business type").selectOption("dental_office");
  await expect(page.getByText("No leads match")).toBeVisible();
  await page.getByLabel("Business type").selectOption("medical_office");
  await expect(table.getByRole("row")).toHaveCount(3);

  await table.getByRole("link", { name: `${RUN} Alpha Dental` }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${RUN} Alpha Dental`);
  await expect(page.getByRole("link", { name: "Call 703-555-0112" })).toHaveAttribute(
    "href",
    "tel:7035550112",
  );
  await expect(page.getByRole("link", { name: "Email" })).toHaveCount(0);
  const contact = page.getByRole("region", { name: "Business contact" });
  await expect(contact).toContainText("Practice manager");
  await expect(contact).toContainText("Verified ");
  await expect(contact).toContainText("Not found");
  await expect(page.getByRole("region", { name: "Extra details" })).toContainText("Estimate");
  await expect(page.getByRole("link", { name: /Permit source/ })).toHaveAttribute(
    "href",
    "https://records.example.com/1",
  );
  await page.getByRole("link", { name: "All leads" }).click();
  await expect(page).toHaveURL("/leads");
});

test("another company's lead is not found", async ({ page }) => {
  const [owner, other] = [await company(), await company()];
  await sentLead(owner.id, `${RUN} Private Practice`);
  const { data } = await owner.client.rpc("my_leads");
  await signIn(page, other.email, "/dashboard");
  const response = await page.goto(`/leads/${data![0].id}`);
  await expect(page.getByText("Private Practice")).toHaveCount(0);
  await expect(page.getByText("could not be found")).toBeVisible();
  expect(response).not.toBeNull();
  await page.goto("/leads/not-an-id");
  await expect(page.getByText("could not be found")).toBeVisible();
});

test("a blocked company keeps its leads, and a wrong one says so", async ({ page }) => {
  const account = await company();
  const one = await sentLead(account.id, `${RUN} Kept Clinic`);
  await api.client.rpc("mark_lead_incorrect", {
    p_lead_id: one.id,
    p_version: await one.version(),
    p_reason: "Secret internal note",
  });
  await api.client.rpc("set_company_block", {
    p_company_id: account.id,
    p_blocked: true,
    p_reason: "Secret block reason",
  });
  await signIn(page, account.email, "/dashboard");
  await page.goto("/leads");
  await expect(page.getByText("Your account is on hold.")).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Incorrect");
  await page.getByRole("link", { name: `${RUN} Kept Clinic` }).click();
  await expect(page.getByText("Incorrect", { exact: true })).toBeVisible();
  await expect(page.getByText("It no longer counts toward your guarantee.")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Call/ })).toHaveCount(0);
  await expect(page.locator('a[href^="tel:"], a[href^="mailto:"]')).toHaveCount(0);
  // What was sent is still there.
  await expect(page.getByRole("region", { name: "Business contact" })).toContainText("703-555-0112");
  await expect(page.getByText("Secret")).toHaveCount(0);
});

test("the lead screens fit every width and work from the keyboard", async ({ page }) => {
  const account = await company();
  await sentLead(account.id, `${RUN} A Deliberately Long Practice Name For A Narrow Screen`);
  await signIn(page, account.email, "/dashboard");
  const { data } = await account.client.rpc("my_leads");

  await page.goto("/leads");
  const link = page.getByRole("table").getByRole("link");
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`/leads/${data![0].id}`);

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, label] of [
      ["/leads", "leads"],
      [`/leads/${data![0].id}`, "lead"],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(page), `${label} at ${width}`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) {
        await page.screenshot({
          path: `${process.env.SHOTS}/customer-${label}-${width}.png`,
          fullPage: true,
        });
      }
    }
  }
});

test("visitors are sent to sign in", async ({ page }) => {
  await page.goto("/leads");
  await expect(page).toHaveURL(/\/login/);
});
