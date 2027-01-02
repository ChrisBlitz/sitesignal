import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { mailedLink, type LinkType } from "../helpers/mail";
import { anonClient, cleanUp, PASSWORD, serviceClient, uniqueEmail } from "../helpers/supabase";

const emails: string[] = [];

test.afterAll(async () => {
  const { data } = await serviceClient().from("users").select("id").in("email", emails);
  await cleanUp(data?.map((user) => user.id) ?? []);
});

function track(label: string) {
  const email = uniqueEmail(label);
  emails.push(email);
  return email;
}

/** The path of the confirm link in the newest message to this address. */
async function linkFromMail(to: string, type: LinkType) {
  const url = await mailedLink(to, type);
  return url.pathname + url.search;
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function logOut(page: Page) {
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
}

async function register(page: Page, email: string) {
  await page.goto("/register");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");

  await page.goto(await linkFromMail(email, "email"));
  await page.getByRole("button", { name: "Confirm my email" }).click();
  await expect(page).toHaveURL("/account-setup");
  await page.getByLabel("Your name").fill("Robin Tester");
  await page.getByLabel("Company name").fill("Robin Cleaning");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Repeat the password").fill(PASSWORD);
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL("/onboarding");
  await page.getByRole("checkbox", { name: "Loudoun County" }).click();
  await page.getByRole("checkbox", { name: "General office cleaning" }).click();
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL("/dashboard");
}

test("a stranger who registered an address first gets nothing when its owner registers", async ({
  page,
}) => {
  const email = track("claimed");
  const stranger = await anonClient().auth.signUp({ email, password: "stranger-password-123" });
  expect(stranger.error).toBeNull();
  // The mail server allows one message a second to an address.
  await page.waitForTimeout(1_100);

  await register(page, email);
  const attempt = await anonClient().auth.signInWithPassword({
    email,
    password: "stranger-password-123",
  });
  expect(attempt.data.session).toBeNull();
  await logOut(page);
  await signIn(page, email, PASSWORD);
  await expect(page).toHaveURL("/dashboard");
});

test("a password reset on one device ends the session on another", async ({ page, browser }) => {
  const email = track("two-devices");
  await register(page, email);

  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  await signIn(other, email, PASSWORD);
  await expect(other).toHaveURL("/dashboard");

  await logOut(page);
  await page.waitForTimeout(1_100);
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("reset link is on its way");
  await page.goto(await linkFromMail(email, "recovery"));
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("New password").fill("a-brand-new-password");
  await page.getByLabel("Repeat the password").fill("a-brand-new-password");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page).toHaveURL("/dashboard");

  await other.reload();
  await expect(other).toHaveURL("/login");
  await elsewhere.close();
});

test("a new customer registers, confirms, signs out, signs in and is kept out of admin", async ({
  page,
}) => {
  const email = track("customer");
  await register(page, email);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Good (morning|afternoon|evening), Robin\.$/);
  await expect(page.locator("aside")).toContainText("Robin Cleaning");

  await logOut(page);
  await page.goto("/dashboard");
  await expect(page).toHaveURL("/login");

  await signIn(page, email, "not-the-password");
  await expect(page.getByRole("alert").filter({ hasText: "don't match" })).toBeVisible();

  await signIn(page, email, PASSWORD);
  await expect(page).toHaveURL("/dashboard");

  await page.goto("/admin");
  await expect(page).toHaveURL("/no-access");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("don't have access");
});

test("a customer resets a forgotten password", async ({ page }) => {
  const email = track("forgot");
  await register(page, email);
  await logOut(page);

  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("reset link is on its way");

  const link = await linkFromMail(email, "recovery");
  await page.goto(link);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL("/reset-password");
  await page.getByLabel("New password").fill("a-brand-new-password");
  await page.getByLabel("Repeat the password").fill("a-brand-new-password");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page).toHaveURL("/dashboard");

  await logOut(page);
  await signIn(page, email, "a-brand-new-password");
  await expect(page).toHaveURL("/dashboard");

  // A used link does nothing.
  await logOut(page);
  await page.goto(link);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("That link didn't work");
});

test("a provisioned admin lands in the admin area", async ({ page }) => {
  const email = track("admin");
  const output = execFileSync("node", ["scripts/create-admin.mjs", email, "Avery Admin"], {
    encoding: "utf8",
  });
  const link = new URL(/https?:\/\/\S+/.exec(output)![0]);

  await page.goto(link.pathname + link.search);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("New password").fill(PASSWORD);
  await page.getByLabel("Repeat the password").fill(PASSWORD);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page).toHaveURL("/admin");
  await expect(page.locator("aside")).toContainText("Avery Admin");

  await page.goto("/dashboard");
  await expect(page).toHaveURL("/admin");
});

for (const path of ["/", "/dashboard", "/admin", "/account-setup", "/reset-password"]) {
  test(`a signed-out visitor to ${path} is sent to sign in`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL("/login");
  });
}

test("forms check input before sending, on a phone too", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/register");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
