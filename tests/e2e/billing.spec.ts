import { expect, test, type Page } from "@playwright/test";
import { signIn } from "../helpers/browser";
import { BILLING_SECRET, FAKE_STRIPE_PORT, fakeStripe, signedEvent } from "../helpers/fake-stripe";
import { cleanUp, createAdmin, saveSettings, serviceClient, signUpConfirmed } from "../helpers/supabase";

const RUN = `BI-${Date.now()}`;
const users: string[] = [];
let fake: Awaited<ReturnType<typeof fakeStripe>>;
let customer: { email: string; id: string };
let adminEmail: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  fake = await fakeStripe(FAKE_STRIPE_PORT);
  const stored = await serviceClient().rpc("set_billing_secret", { p_secret: BILLING_SECRET });
  if (stored.error) throw stored.error;
  const admin = await createAdmin();
  users.push(admin.userId);
  adminEmail = admin.email;
  const account = await signUpConfirmed({ full_name: "Dana Owner", company_name: `${RUN} Cleaning` });
  users.push(account.userId);
  const saved = await saveSettings(account.client);
  if (saved.error) throw saved.error;
  const { data } = await account.client.from("companies").select("id").single();
  customer = { email: account.email, id: data!.id };
});

test.afterAll(async () => {
  await fake.close();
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

test("a company subscribes, then cancels in the portal", async ({ page }) => {
  await signIn(page, customer.email, "/dashboard");
  await page.getByRole("link", { name: "Go to billing" }).click();
  await expect(page.getByRole("heading", { name: /\$99\.00 for your first month/ })).toBeVisible();
  await expect(page.getByText("Nothing billed yet")).toBeVisible();
  await shot(page, "billing-subscribe");
  await fits(page);

  await page.getByRole("button", { name: "Subscribe" }).click();
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page.getByText("Current period")).toBeVisible();
  await expect(page.getByText("VISA 4242")).toBeVisible();
  const history = page.getByRole("table", { name: "Billing history" });
  await expect(history).toContainText("$99.00");
  await expect(history).toContainText("Paid");
  await shot(page, "billing");
  await fits(page);

  await page.getByRole("button", { name: "Manage billing in Stripe" }).click();
  await page.getByRole("button", { name: "Cancel plan" }).click();
  await expect(page.getByText("You won't be charged again.")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByText("Subscription active")).toBeVisible();
});

test("the webhook takes a signed notification only", async ({ request }) => {
  const subscription = [...fake.subscriptions.values()][0];
  const payload = JSON.stringify({
    id: `evt_${RUN}`,
    object: "event",
    type: "customer.subscription.updated",
    data: { object: { id: subscription.id, customer: subscription.customer } },
  });
  const forged = await request.post("/api/webhooks/stripe", {
    headers: signedEvent(payload, "whsec_someone_else"),
    data: payload,
  });
  expect(forged.status()).toBe(401);
  const real = await request.post("/api/webhooks/stripe", {
    headers: signedEvent(payload),
    data: payload,
  });
  expect(await real.json()).toEqual({ result: "saved" });
});

test("an admin sees the billing, and blocking stops renewal", async ({ page }) => {
  const subscription = [...fake.subscriptions.values()][0];
  subscription.cancel_at_period_end = false;
  subscription.cancel_at = null;

  await signIn(page, adminEmail);
  await page.goto(`/admin/customers/${customer.id}`);
  await expect(page.getByRole("region", { name: "Billing" })).toContainText("$99.00");
  await page.getByRole("button", { name: "Refresh from Stripe" }).click();
  await expect(page.getByText("Up to date.")).toBeVisible();
  await page.getByRole("button", { name: "Block company" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("textbox").fill("Test block");
  await dialog.getByRole("button", { name: "Block" }).click();
  await expect(page.getByRole("region", { name: "Billing" })).toContainText("Renewal is stopped");
  expect(subscription.cancel_at_period_end).toBe(true);
  await shot(page, "admin-billing");
  await fits(page);
});
