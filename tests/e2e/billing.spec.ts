import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { signIn } from "../helpers/browser";
import {
  BILLING_SECRET,
  COUPON_ID,
  FAKE_STRIPE_PORT,
  FAKE_STRIPE_URL,
  fakeStripe,
  signedEvent,
} from "../helpers/fake-stripe";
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

/** A company whose first, $99, period ended with no leads, told to the app as Stripe would. */
async function shortCompany(request: APIRequestContext, name: string) {
  const account = await signUpConfirmed({ full_name: "Dana Owner", company_name: name });
  users.push(account.userId);
  const saved = await saveSettings(account.client);
  if (saved.error) throw saved.error;
  const { data } = await account.client.from("companies").select("id").single();

  const call = async (path: string, form: Record<string, string>) =>
    (await request.post(`${FAKE_STRIPE_URL}/v1/${path}`, { form })).json();
  const customer = await call("customers", { "metadata[company_id]": data!.id });
  const session = await call("checkout/sessions", {
    customer: customer.id,
    "discounts[0][coupon]": COUPON_ID,
    success_url: "http://localhost/billing",
  });
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  const subscription = fake.complete(session.id, ago(40));
  fake.renew(subscription.id, ago(9), true);
  const payload = JSON.stringify({
    id: `evt_${customer.id}`,
    object: "event",
    type: "invoice.paid",
    data: { object: { customer: customer.id } },
  });
  const told = await request.post("/api/webhooks/stripe", {
    headers: signedEvent(payload),
    data: payload,
  });
  expect(told.status()).toBe(200);
  return { email: account.email, customer: customer.id as string, name };
}

test("an admin refunds a short period, and the customer sees it", async ({ page, request }) => {
  const short = await shortCompany(request, `${RUN} Short Co`);
  const held = await shortCompany(request, `${RUN} Held Co`);
  const invoice = [...fake.invoices.values()].find((i) => i.customer === held.customer)!;
  fake.refund(invoice.id, 1000);
  const payload = JSON.stringify({
    id: `evt_again_${held.customer}`,
    object: "event",
    type: "charge.refunded",
    data: { object: { customer: held.customer } },
  });
  await request.post("/api/webhooks/stripe", { headers: signedEvent(payload), data: payload });

  await signIn(page, adminEmail);
  await page.goto("/admin/billing");
  const due = page.getByRole("list", { name: "Refunds due" });
  const item = due.getByRole("listitem").filter({ hasText: short.name });
  await expect(item).toContainText("0 of 6 leads, $99.00");
  await expect(due.getByRole("listitem").filter({ hasText: held.name })).toContainText(
    "Held. Part of it was already refunded in Stripe.",
  );
  await shot(page, "admin-refunds-due");
  await fits(page);

  await item.getByRole("button", { name: /Approve refund/ }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(`Refund $99.00 to ${short.name}?`);
  await dialog.getByRole("button", { name: "Refund" }).click();
  const log = page.getByRole("list", { name: "Refund log" });
  await expect(log.getByRole("listitem").filter({ hasText: short.name })).toContainText("Refunded");

  await page.getByRole("button", { name: new RegExp(`Close by hand for ${held.name}`) }).click();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog.getByText("Say how this was settled.")).toBeVisible();
  await dialog.getByLabel("How it was settled").fill("Rest paid by bank transfer");
  await dialog.getByLabel("Reference").fill("BANK-1");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(log.getByRole("listitem").filter({ hasText: held.name })).toContainText(
    "Settled by hand",
  );
  await shot(page, "admin-refunds-log");
  await fits(page);

  await page.context().clearCookies();
  await signIn(page, short.email, "/dashboard");
  await page.goto("/billing");
  const refunds = page.getByRole("table", { name: "Guarantee refunds" });
  await expect(refunds).toContainText("$99.00");
  await expect(refunds).toContainText("Refunded");
  await shot(page, "billing-refunded");
  await fits(page);
});
