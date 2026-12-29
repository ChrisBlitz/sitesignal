import { expect, test, type Page } from "@playwright/test";
import { makeAdmin, overflow, signIn } from "../helpers/browser";
import { fakeResend, SENDING_SECRET, signed, WEBHOOK_SECRET } from "../helpers/fake-resend";
import { leadVersion, qualifiedLead, subscribedCompany } from "../helpers/sent-lead";
import {
  cleanUp,
  createAdmin,
  retirePermits,
  serviceClient,
  subscribe,
} from "../helpers/supabase";

const RUN = `REPE-${Date.now()}`;
const users: string[] = [];
let ui: { id: string; email: string };
let api: Awaited<ReturnType<typeof createAdmin>>;
let next = 0;
let mail: Awaited<ReturnType<typeof fakeResend>>;

// One stand-in mail server, so these run one at a time.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  mail = await fakeResend();
  const set = await serviceClient().rpc("set_email_webhook_secret", { p_secret: WEBHOOK_SECRET });
  if (set.error) throw set.error;
  const stored = await serviceClient().rpc("set_sending_secret", { p_secret: SENDING_SECRET });
  if (stored.error) throw stored.error;
  ui = await makeAdmin("reports");
  api = await createAdmin();
  users.push(ui.id, api.userId);
});

test.afterAll(async () => {
  await mail.close();
  await retirePermits(RUN);
  await cleanUp(users);
});

/**
 * Fills the introduction once the page is listening: text put in before then
 * isn't seen. An empty value only waits.
 */
async function write(page: Page, text: string) {
  const field = page.getByLabel("Introduction (optional)");
  const save = page.getByRole("button", { name: "Save introduction" });
  await expect(async () => {
    await field.fill("");
    await field.fill("x");
    await expect(save).toBeEnabled({ timeout: 500 });
  }).toPass();
  await field.fill(text);
}

async function prepared(label = "Practice") {
  const n = next++;
  const account = await subscribedCompany(`${RUN} Cleaning ${n}`, users);
  const lead = await qualifiedLead(api, `${RUN}-${n}`, `${RUN} ${label} ${n}`);
  const { data } = await api.client.rpc("assign_lead", {
    p_lead_id: lead.id,
    p_company_id: account.id,
    p_version: await leadVersion(lead.id),
  });
  expect(data).toBe("assigned");
  return { account, lead };
}

test("a due report is reviewed with its email, and the introduction added", async ({ page }) => {
  const { account, lead } = await prepared();
  await signIn(page, ui.email);
  await page.goto("/admin/reports");
  const row = page.getByRole("row").filter({ hasText: account.name });
  await expect(row).toContainText("Report 1");
  await expect(row).toContainText("1 ready");
  await row.getByRole("link", { name: account.name }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(account.name);
  await expect(page.getByRole("table", { name: "Assigned leads" })).toContainText(lead.name);
  await expect(page.getByRole("heading", { name: /1 of 6 with this report/ })).toBeVisible();
  const email = page.frameLocator('iframe[title="Email as it will look"]');
  await expect(email.getByRole("heading", { name: lead.name })).toBeVisible();
  await expect(email.getByText(/703-555-/)).toBeVisible();
  await expect(email.getByText("We haven't confirmed")).toBeVisible();
  await write(page, "A <b>busy</b> fortnight.");
  await page.getByRole("button", { name: "Save introduction" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(email.getByText("A <b>busy</b> fortnight.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Introduction (optional)")).toHaveValue("A <b>busy</b> fortnight.");
});

test("a lead that no longer fits is held back with the reason", async ({ page }) => {
  const { account, lead } = await prepared();
  await subscribe(account.id, { status: "canceled", paid_through: "2000-01-01T00:00:00Z" });
  await signIn(page, ui.email);
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: account.name })).toHaveCount(0);
  await page.goto(`/admin/reports/${account.id}`);
  const held = page.getByRole("region", { name: "Held back" });
  await expect(held).toContainText(lead.name);
  await expect(held).toContainText("No active subscription");
  await expect(page.getByText("No email to preview")).toBeVisible();
});

test("the report screens work from the keyboard and fit every width", async ({ page }) => {
  const { account } = await prepared("A Deliberately Long Practice Name For A Narrow Screen");
  await signIn(page, ui.email);
  await page.goto(`/admin/reports/${account.id}`);
  await write(page, "");
  await page.getByLabel("Introduction (optional)").focus();
  await page.keyboard.type("Typed from the keyboard.");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Save introduction" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  for (const width of [1440, 768, 390]) {
    for (const [path, label] of [
      ["/admin/reports", "reports-due"],
      [`/admin/reports/${account.id}`, "reports-one"],
    ]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(page), `${label} at ${width}`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) {
        await page.screenshot({ path: `${process.env.SHOTS}/${label}-${width}.png`, fullPage: true });
      }
    }
  }

  // The preview on a phone, scrolled to: a whole-page capture can't draw it.
  const frame = page.locator('iframe[title="Email as it will look"]');
  await frame.scrollIntoViewIfNeeded();
  const email = frame.contentFrame();
  await expect(email.getByText("Hi Dana,")).toBeInViewport();
  expect(await email.locator("body").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/reports-email-390.png` });
  }
});

async function openReport(page: Page, companyId: string) {
  await signIn(page, ui.email);
  await page.goto(`/admin/reports/${companyId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

async function confirmSend(page: Page) {
  await page.getByRole("button", { name: "Send report" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Send", exact: true }).click();
}

const sendsFor = async (companyId: string) =>
  (await serviceClient().from("report_sends").select("*").eq("company_id", companyId)).data!;

test("what was previewed is sent once, and the customer then has the leads", async ({
  page,
  browser,
}) => {
  const { account, lead } = await prepared();
  await openReport(page, account.id);
  await write(page, "A good fortnight.");
  await page.getByRole("button", { name: "Save introduction" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  const frame = page.locator('iframe[title="Email as it will look"]');
  await expect(frame).toHaveAttribute("srcdoc", /A good fortnight\./);
  const previewed = await frame.getAttribute("srcdoc");

  // A second tab, opened before anything was sent.
  const other = await (await browser.newContext()).newPage();
  await openReport(other, account.id);

  await confirmSend(page);
  await expect(page.getByRole("status").filter({ hasText: "Sent." })).toBeVisible();
  const sent = mail.deliveredTo(account.email);
  expect(sent).toHaveLength(1);
  const request = mail.requests.find((r) => r.body.to === account.email)!;
  expect(request.body.html).toBe(previewed);
  expect(request.body.text).toContain("A good fortnight.");
  const [record] = await sendsFor(account.id);
  expect(request.key).toBe(record.id);
  expect(record).toMatchObject({ status: "sent", lead_count: 1 });
  await expect(page.getByRole("table", { name: "Sent reports" })).toContainText("Accepted");

  await confirmSend(other);
  await expect(other.getByRole("alert").filter({ hasText: "Nothing was sent" })).toBeVisible();
  expect(mail.deliveredTo(account.email)).toHaveLength(1);
  await other.context().close();

  const customer = await (await browser.newContext()).newPage();
  await signIn(customer, account.email, "/dashboard");
  await customer.goto("/leads");
  await expect(customer.getByRole("table")).toContainText(lead.name);
  await customer.context().close();
});

test("an unconfirmed send is held, and trying again can't deliver twice", async ({ page }) => {
  const { account } = await prepared();
  await openReport(page, account.id);
  mail.next("lost");
  await confirmSend(page);
  const held = page.getByRole("region", { name: "A send is unconfirmed" });
  await expect(held).toContainText("Test outage");
  await expect(page.getByRole("button", { name: "Send report" })).toHaveCount(0);
  expect((await account.client.rpc("my_leads")).data).toEqual([]);
  await page.goto("/admin/reports");
  const due = page.getByRole("table", { name: "Reports due" });
  await expect(due.getByRole("row").filter({ hasText: account.name })).toContainText(
    "Send unconfirmed",
  );
  await page.goto(`/admin/reports/${account.id}`);
  if (process.env.SHOTS) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(held).toBeVisible();
      await page.screenshot({ path: `${process.env.SHOTS}/reports-unconfirmed-${width}.png` });
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }

  await held.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("table", { name: "Sent reports" })).toContainText("Accepted");
  await expect(held).toHaveCount(0);
  expect(mail.deliveredTo(account.email)).toHaveLength(1);
  const attempts = mail.requests.filter((r) => r.body.to === account.email);
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  expect((await account.client.rpc("my_leads")).data).toHaveLength(1);

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("table", { name: "Sent reports" })).toBeVisible();
    expect(await overflow(page), `history at ${width}`).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) {
      await page.screenshot({
        path: `${process.env.SHOTS}/reports-history-${width}.png`,
        fullPage: true,
      });
    }
  }
});

test("a refused email delivers nothing and can be sent again", async ({ page }) => {
  const { account } = await prepared();
  await openReport(page, account.id);
  mail.next("reject");
  await confirmSend(page);
  await expect(page.getByRole("alert").filter({ hasText: "Test refusal" })).toBeVisible();
  expect((await account.client.rpc("my_leads")).data).toEqual([]);
  await expect(page.getByRole("table", { name: "Sent reports" })).toContainText("Failed");
  await confirmSend(page);
  await expect(page.getByRole("status").filter({ hasText: "Sent." })).toBeVisible();
  expect(mail.deliveredTo(account.email)).toHaveLength(1);
});

test("an unconfirmed send is marked sent only once the provider confirms it", async ({
  page,
  request,
}) => {
  const { account } = await prepared();
  await openReport(page, account.id);
  mail.next("lost");
  await confirmSend(page);
  const held = page.getByRole("region", { name: "A send is unconfirmed" });
  await expect(held).toContainText("only be marked as sent once the email service confirms");
  await expect(held.getByRole("button", { name: "Mark as sent" })).toHaveCount(0);
  await expect(held.getByRole("button", { name: "Mark as not sent" })).toBeVisible();

  // The provider's own notification, naming the send by the tag it was given.
  const tags = mail.requests.find((r) => r.body.to === account.email)!.body.tags!;
  const payload = JSON.stringify({
    type: "email.sent",
    created_at: new Date().toISOString(),
    data: {
      email_id: `provider-${tags[0].value}`,
      tags: Object.fromEntries(tags.map((tag) => [tag.name, tag.value])),
    },
  });
  const posted = await request.post("/api/webhooks/resend", {
    headers: { "content-type": "application/json", ...signed(payload) },
    data: payload,
  });
  expect(posted.status()).toBe(200);

  await page.reload();
  await expect(held.getByRole("button", { name: "Mark as not sent" })).toHaveCount(0);
  await held.getByRole("button", { name: "Mark as sent" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Mark as sent" }).click();
  await expect(dialog).toContainText("Say what happened.");
  await expect(dialog).toContainText("Say how you checked.");
  await dialog.getByLabel("What happened").fill("Our connection dropped.");
  await dialog.getByLabel("How you checked").fill("Listed as sent in the dashboard.");
  await dialog.getByRole("button", { name: "Mark as sent" }).click();
  await expect(page.getByRole("table", { name: "Sent reports" })).toContainText(
    "Listed as sent in the dashboard.",
  );
  expect((await account.client.rpc("my_leads")).data).toHaveLength(1);
});

test("signed news from the provider is shown; anything unsigned is refused", async ({
  page,
  request,
}) => {
  const { account } = await prepared();
  await openReport(page, account.id);
  await confirmSend(page);
  await expect(page.getByRole("status").filter({ hasText: "Sent." })).toBeVisible();
  const [record] = await sendsFor(account.id);
  const payload = JSON.stringify({
    type: "email.bounced",
    created_at: new Date().toISOString(),
    data: { email_id: record.provider_message_id, bounce: { message: "Mailbox does not exist" } },
  });
  const post = (headers: Record<string, string>, data = payload) =>
    request.post("/api/webhooks/resend", {
      headers: { "content-type": "application/json", ...headers },
      data,
    });

  expect((await post({})).status()).toBe(401);
  const forged = `whsec_${Buffer.from("some other secret entirely").toString("base64")}`;
  expect((await post(signed(payload, "msg_forged", forged))).status()).toBe(401);
  expect((await post(signed(payload), payload.replace("bounced", "delivered"))).status()).toBe(401);
  await page.reload();
  await expect(page.getByRole("table", { name: "Sent reports" })).toContainText("Accepted");

  const headers = signed(payload);
  expect((await post(headers)).status()).toBe(200);
  expect((await post(headers)).status()).toBe(200);
  await page.reload();
  await expect(page.getByRole("table", { name: "Sent reports" })).toContainText("Bounced");
  // A bounce doesn't take back what the customer has in their account.
  expect((await account.client.rpc("my_leads")).data).toHaveLength(1);
});

test("customers can't reach the report screens", async ({ page }) => {
  const account = await subscribedCompany(`${RUN} Nosy ${next++}`, users);
  await signIn(page, account.email, "/dashboard");
  await page.goto("/admin/reports");
  await expect(page).not.toHaveURL(/\/admin\/reports/);
});
