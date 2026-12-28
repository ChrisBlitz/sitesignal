import { expect, test, type Page } from "@playwright/test";
import { cleanUp, createAdmin, serviceClient, signUpConfirmed } from "../helpers/supabase";
import { overflow, signIn } from "../helpers/browser";

// Fictional companies in a throwaway local database, removed afterwards.
const RUN = `E2C-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let next = 0;

test.beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
});

test.afterAll(() => cleanUp(users));

async function customer({ onboard = true } = {}) {
  const name = `${RUN}-${next++} Cleaning`;
  const account = await signUpConfirmed({ full_name: "Casey Owner", company_name: name }, undefined, {
    onboard,
  });
  users.push(account.userId);
  return { ...account, name };
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const box = (page: Page, name: string | RegExp) => page.getByRole("checkbox", { name });
const fairfaxBox = /We serve Fairfax County/;

test("a new company onboards, then appears in Customers", async ({ page }) => {
  const account = await customer({ onboard: false });
  await signIn(page, account.email, "/onboarding");

  // Every customer page leads back here until it is done.
  for (const path of ["/dashboard", "/settings"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/onboarding");
  }
  await button(page, "Finish setup").click();
  await expect(page.getByText("Choose at least one county, or join a waitlist.")).toBeVisible();
  await expect(page.getByText("Choose at least one kind of cleaning.")).toBeVisible();

  await page.getByLabel("Website (optional)").fill("javascript:alert(1)");
  await box(page, "Loudoun County").click();
  await box(page, "Medical office cleaning").click();
  await button(page, "Finish setup").click();
  await expect(page.getByText("Enter a web address, like example.com.")).toBeVisible();
  await page.getByLabel("Website (optional)").fill("potomac.example.com");
  await page.getByLabel("Employee count (optional)").selectOption({ label: "6–15" });
  await button(page, "Finish setup").click();
  await expect(page).toHaveURL("/dashboard");

  await page.goto("/onboarding");
  await expect(page).toHaveURL("/dashboard");

  await page.context().clearCookies();
  await signIn(page, admin.email);
  await page.goto("/admin/customers");
  await page.getByRole("searchbox").fill(account.email);
  await button(page, "Search").click();
  const row = page.getByRole("row").filter({ hasText: account.name });
  await expect(row).toContainText(account.email);
  await expect(row).toContainText("Loudoun County");
  await expect(row).toContainText("Medical office cleaning");
  await expect(row).toContainText("No subscription");

  await row.getByRole("link").click();
  await expect(page.getByRole("link", { name: /potomac\.example\.com/ })).toHaveAttribute(
    "href",
    "https://potomac.example.com",
  );
  await expect(page.getByText("6–15")).toBeVisible();
});

test("a company outside the covered counties joins the waitlist", async ({ page }) => {
  const account = await customer({ onboard: false });
  await signIn(page, account.email, "/onboarding");
  await box(page, fairfaxBox).click();
  await box(page, "General office cleaning").click();
  await button(page, "Finish setup").click();
  await expect(page).toHaveURL("/dashboard");

  await page.context().clearCookies();
  await signIn(page, admin.email);
  await page.goto(`/admin/customers?q=${encodeURIComponent(account.name)}&status=waitlist`);
  await expect(page.getByRole("row").filter({ hasText: account.name })).toContainText(
    "Fairfax County (waitlist)",
  );
});

test("settings save, warn about unsaved changes and refuse an empty choice", async ({ page }) => {
  const account = await customer();
  await signIn(page, account.email, "/dashboard");
  await page.getByRole("link", { name: "Company settings" }).click();
  await expect(page.getByText("Everything is saved.")).toBeVisible();
  await expect(button(page, "Save changes")).toBeDisabled();

  // Off and on again is no change.
  await box(page, "General office cleaning").click();
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();
  await box(page, "General office cleaning").click();
  await expect(page.getByText("Everything is saved.")).toBeVisible();

  await box(page, "Loudoun County").click();
  await button(page, "Save changes").click();
  await expect(page.getByText("Choose at least one county, or join a waitlist.")).toBeVisible();
  await box(page, "Loudoun County").click();

  await page.getByLabel("Company name").fill(`${account.name} Renamed`);
  await page.getByLabel("Phone").fill("703-555-0100");
  let asked = 0;
  page.once("dialog", (dialog) => {
    asked += 1;
    void dialog.dismiss();
  });
  await page.getByRole("link", { name: "Overview" }).click();
  await expect(page).toHaveURL("/settings");
  expect(asked).toBe(1);

  await button(page, "Save changes").click();
  await expect(page.getByText("Everything is saved.")).toBeVisible();
  // The sidebar follows.
  await expect(page.getByText(`${account.name} Renamed`).first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Phone")).toHaveValue("703-555-0100");

  // A change made elsewhere is not overwritten.
  await serviceClient()
    .from("companies")
    .update({ phone: "703-555-0111" })
    .eq("name", `${account.name} Renamed`);
  await page.getByLabel("Phone").fill("703-555-0122");
  await button(page, "Save changes").click();
  await expect(page.getByRole("alert").filter({ hasText: "Nothing was saved" })).toBeVisible();
});

test("an admin blocks and unblocks with a reason the customer never sees", async ({ page }) => {
  const account = await customer();
  await signIn(page, admin.email);
  await page.goto(`/admin/customers?q=${encodeURIComponent(account.name)}`);
  await page.getByRole("link", { name: account.name }).click();

  const dialog = page.getByRole("alertdialog");
  await button(page, "Block company").click();
  await expect(dialog.getByLabel("Why you're blocking it")).toBeFocused();
  await dialog.getByRole("button", { name: "Block" }).click();
  await expect(dialog.getByText("Give a reason.")).toBeVisible();
  await dialog.getByLabel("Why you're blocking it").fill("Secret internal reason");
  await dialog.getByRole("button", { name: "Block" }).click();
  await expect(page.getByText("Company blocked.")).toBeVisible();
  const history = page.getByRole("region", { name: "Block history" }).getByRole("listitem");
  await expect(history.first()).toContainText("Secret internal reason");
  await expect(history.first()).toContainText(admin.email);

  await page.context().clearCookies();
  await signIn(page, account.email, "/dashboard");
  for (const path of ["/dashboard", "/settings"]) {
    await page.goto(path);
    await expect(page.getByText("Your account is on hold. Contact us.")).toBeVisible();
    expect(await page.content()).not.toContain("Secret internal reason");
  }

  await page.context().clearCookies();
  await signIn(page, admin.email);
  await page.goto(`/admin/customers?q=${encodeURIComponent(account.name)}&status=blocked`);
  await page.getByRole("link", { name: account.name }).click();
  await button(page, "Unblock company").click();
  await dialog.getByLabel("Why you're unblocking it").fill("Sorted out");
  await dialog.getByRole("button", { name: "Unblock" }).click();
  await expect(page.getByText("Company unblocked.")).toBeVisible();
  await expect(page.getByText("Company blocked.")).toHaveCount(0);
  await expect(history).toContainText(["Unblocked", "Blocked"]);
});

test("the new screens are closed to the wrong people", async ({ page }) => {
  for (const path of ["/onboarding", "/settings", "/admin/customers"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
  const account = await customer();
  await signIn(page, account.email, "/dashboard");
  const { data } = await account.client.from("companies").select("id").single();
  for (const path of ["/admin/customers", `/admin/customers/${data!.id}`]) {
    await page.goto(path);
    await expect(page).toHaveURL("/no-access");
  }
  await page.context().clearCookies();
  await signIn(page, admin.email);
  for (const path of ["/onboarding", "/settings"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/admin");
  }
  await page.goto("/admin/customers/00000000-0000-4000-8000-000000000000");
  await expect(page.getByText("Company not found")).toBeVisible();
  await page.goto("/admin/customers?q=no-such-company-anywhere");
  await expect(page.getByText("No companies match")).toBeVisible();
});

test("the new screens work by keyboard and fit every width", async ({ page }) => {
  const fresh = await customer({ onboard: false });
  const done = await customer();
  const longName = `A Deliberately Long Cleaning Company Name ${RUN}`;
  await serviceClient()
    .from("companies")
    .update({ name: longName, website: "https://averyveryveryverylongdomainname.example.com/a/b/c" })
    .eq("id", (await done.client.from("companies").select("id").single()).data!.id);
  const { data } = await done.client.from("companies").select("id").single();

  const shoot = async (label: string, width: number) => {
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await overflow(page), `${label} at ${width}`).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/${label}-${width}.png`, fullPage: true });
    }
  };
  for (const [email, landing, screens] of [
    [fresh.email, "/onboarding", [["onboarding", "/onboarding"]]],
    [done.email, "/dashboard", [["settings", "/settings"]]],
    [
      admin.email,
      "/admin",
      [
        ["customers", `/admin/customers?q=${RUN}`],
        ["customer", `/admin/customers/${data!.id}`],
      ],
    ],
  ] as const) {
    await page.context().clearCookies();
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, email, landing);
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [label, path] of screens) {
        await page.goto(path);
        await shoot(label, width);
        // A long name or email is cut short, not allowed to spill out of the sidebar.
        const spill = await page.evaluate(() => {
          const aside = document.querySelector("aside");
          return aside ? aside.scrollWidth - aside.clientWidth : 0;
        });
        expect(spill, `sidebar on ${label} at ${width}`).toBeLessThanOrEqual(0);
      }
    }
  }

  // Checkboxes answer to Space, and the form to Enter.
  await page.context().clearCookies();
  await signIn(page, fresh.email, "/onboarding");
  await box(page, "Loudoun County").focus();
  await page.keyboard.press("Space");
  await box(page, "General office cleaning").focus();
  await page.keyboard.press("Space");
  await expect(box(page, "General office cleaning")).toBeChecked();
  await page.getByLabel("Company name").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/dashboard");
});
