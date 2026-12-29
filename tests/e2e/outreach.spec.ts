import { expect, test } from "@playwright/test";
import { makeAdmin, overflow, signIn } from "../helpers/browser";
import { qualifiedLead, send, subscribedCompany } from "../helpers/sent-lead";
import { cleanUp, createAdmin, retirePermits } from "../helpers/supabase";

const RUN = `OUTE-${Date.now()}`;
const users: string[] = [];
let ui: { id: string; email: string };
let api: Awaited<ReturnType<typeof createAdmin>>;
let next = 0;

test.beforeAll(async () => {
  ui = await makeAdmin("outreach");
  api = await createAdmin();
  users.push(ui.id, api.userId);
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

async function sent(label = "Practice") {
  const n = next++;
  const account = await subscribedCompany(`${RUN} Cleaning ${n}`, users);
  const lead = await qualifiedLead(api, `${RUN}-${n}`, `${RUN} ${label} ${n}`);
  const id = await send(api, lead.id, account.id);
  return { account, lead, id };
}

test("a status saves as chosen, can be undone, and filters the list", async ({ page }) => {
  const { account, id } = await sent();
  await signIn(page, account.email, "/dashboard");
  await page.goto(`/leads/${id}`);
  const panel = page.getByRole("complementary", { name: "Lead tracking" });
  await expect(panel.getByRole("radio", { name: "Not contacted" })).toBeChecked();

  await panel.getByRole("radio", { name: "Interested" }).check();
  await expect(panel.getByRole("status")).toContainText("Saved: Interested.");
  await page.reload();
  await expect(panel.getByRole("radio", { name: "Interested" })).toBeChecked();

  await panel.getByRole("radio", { name: "Won" }).check();
  await panel.getByRole("button", { name: "Undo" }).click();
  await expect(panel.getByRole("radio", { name: "Interested" })).toBeChecked();
  await expect(panel.getByRole("status")).toContainText("Saved: Interested.");

  // Quick choices one after another: the last is what stays.
  await panel.getByRole("radio", { name: "Contacted", exact: true }).check();
  await panel.getByRole("radio", { name: "Responded" }).check();
  await panel.getByRole("radio", { name: "Quote requested" }).check();
  await expect(panel.getByRole("status")).toContainText("Saved: Quote requested.");
  await page.reload();
  await expect(panel.getByRole("radio", { name: "Quote requested" })).toBeChecked();

  await page.goto("/leads");
  await expect(page.getByRole("row").filter({ hasText: `${RUN} Practice` })).toContainText(
    "Quote requested",
  );
  await page.getByLabel("Outreach status").selectOption("won");
  await expect(page.getByText("No leads match")).toBeVisible();
  await page.getByLabel("Outreach status").selectOption("quote_requested");
  await expect(page.getByRole("table")).toBeVisible();
});

test("a stale page doesn't overwrite a newer status", async ({ page }) => {
  const { account, id } = await sent();
  await signIn(page, account.email, "/dashboard");
  await page.goto(`/leads/${id}`);
  await account.client.rpc("set_lead_status", { p_id: id, p_from: "not_contacted", p_to: "won" });
  const panel = page.getByRole("complementary", { name: "Lead tracking" });
  await panel.getByRole("radio", { name: "Lost" }).check();
  await expect(panel.getByRole("alert")).toContainText("changed elsewhere");
  await expect(panel.getByRole("radio", { name: "Won" })).toBeChecked();
});

test("notes are added and kept", async ({ page }) => {
  const { account, id } = await sent();
  await signIn(page, account.email, "/dashboard");
  await page.goto(`/leads/${id}`);
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText("Write a note first.")).toBeVisible();
  await page.getByRole("textbox", { name: "Notes" }).fill("Call back the first week of January.");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByRole("list", { name: "Your notes" })).toContainText("Call back");
  await expect(page.getByRole("textbox", { name: "Notes" })).toHaveValue("");
});

test("a dispute is reported, decided by an admin, and the answer shown", async ({
  page,
  browser,
}) => {
  const { account, id, lead } = await sent("Disputed");
  await account.client.rpc("add_lead_note", { p_id: id, p_body: "Private note" });
  await signIn(page, account.email, "/dashboard");
  await page.goto(`/leads/${id}`);
  await page.getByRole("button", { name: "Report a problem with this lead" }).click();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("Say what is wrong.")).toBeVisible();
  await page.getByLabel("What is wrong").fill("The office never opened.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("We're reviewing your report")).toBeVisible();

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signIn(admin, ui.email);
  await admin.goto("/admin/disputes");
  const item = admin
    .getByRole("list", { name: "Open disputes" })
    .getByRole("listitem")
    .filter({ hasText: lead.name });
  await expect(item).toContainText("The office never opened.");
  await expect(admin.getByText("Private note")).toHaveCount(0);
  await item.getByRole("button", { name: /^Confirm/ }).click();
  await admin.getByLabel("Message to the customer").fill("You're right. It never opened.");
  await admin.getByRole("button", { name: "Confirm dispute" }).click();
  await expect(admin.getByRole("list", { name: "Recently decided" })).toContainText(lead.name);
  await adminContext.close();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Dispute confirmed" })).toBeVisible();
  await expect(page.getByText("You're right. It never opened.")).toBeVisible();
  await expect(page.getByText("This lead no longer counts toward your guarantee.")).toBeVisible();
  await expect(page.locator('a[href^="tel:"], a[href^="mailto:"]')).toHaveCount(0);
});

test("tracking works from the keyboard and every screen fits", async ({ page, browser }) => {
  const { account, id } = await sent("A Deliberately Long Practice Name For A Narrow Screen");
  await account.client.rpc("add_lead_note", { p_id: id, p_body: "x".repeat(200) });
  await account.client.rpc("open_dispute", { p_id: id, p_reason: "y".repeat(200) });
  await signIn(page, account.email, "/dashboard");
  await page.goto(`/leads/${id}`);
  const panel = page.getByRole("complementary", { name: "Lead tracking" });
  await panel.getByRole("radio", { name: "Not contacted" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(panel.getByRole("radio", { name: "Contacted", exact: true })).toBeChecked();
  await expect(panel.getByRole("status")).toContainText("Saved: Contacted.");
  await expect(panel.getByRole("radio", { name: "Contacted", exact: true })).toBeFocused();

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signIn(admin, ui.email);
  for (const width of [1440, 768, 390]) {
    for (const [tab, path, label] of [
      [page, "/leads", "tracking-leads"],
      [page, `/leads/${id}`, "tracking-lead"],
      [admin, "/admin/disputes", "tracking-disputes"],
    ] as const) {
      await tab.setViewportSize({ width, height: 900 });
      await tab.goto(path);
      await expect(tab.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(tab), `${label} at ${width}`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) {
        await tab.screenshot({ path: `${process.env.SHOTS}/${label}-${width}.png`, fullPage: true });
      }
    }
  }
  await adminContext.close();
});

test("customers can't reach the admin queue", async ({ page }) => {
  const account = await subscribedCompany(`${RUN} Nosy ${next++}`, users);
  await signIn(page, account.email, "/dashboard");
  await page.goto("/admin/disputes");
  await expect(page).not.toHaveURL(/\/admin\/disputes/);
});
