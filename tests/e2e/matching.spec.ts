import { expect, test, type Page } from "@playwright/test";
import { ownerUpdate } from "../helpers/database";
import { addPermit, makeAdmin, overflow, signIn } from "../helpers/browser";
import {
  cleanUp,
  createAdmin,
  qualifyPermit,
  retirePermits,
  saveSettings,
  serviceClient,
  signUpConfirmed,
  subscribe,
} from "../helpers/supabase";

const service = serviceClient();
const RUN = `MTE-${Date.now()}`;
const users: string[] = [];
let ui: { id: string; email: string };
let api: Awaited<ReturnType<typeof createAdmin>>;
let next = 0;

test.beforeAll(async () => {
  ui = await makeAdmin("matching");
  api = await createAdmin();
  users.push(ui.id, api.userId);
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

async function lead(name = `${RUN} Clinic ${next}`) {
  const n = next++;
  const permitId = await addPermit(`${RUN}-${n}`, `${200 + n} ${RUN} Ave`, "Ashburn");
  const id = await qualifyPermit(api.client, permitId, name);
  return { id, permitId, name };
}

async function company(label: string, specialties = ["office", "medical"]) {
  const name = `${RUN} ${label}`;
  const account = await signUpConfirmed({ full_name: "Owner", company_name: name }, undefined, {
    onboard: false,
  });
  users.push(account.userId);
  const saved = await saveSettings(account.client, { p_specialties: specialties });
  if (saved.error) throw saved.error;
  const { data } = await account.client.from("companies").select("id").single();
  await subscribe(data!.id);
  return { ...account, id: data!.id, name };
}

const row = (page: Page, name: string) =>
  page.getByRole("table", { name: "Companies" }).getByRole("row").filter({ hasText: name });
const spots = (page: Page) => page.getByRole("list", { name: "Spots" });
const assignButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `Assign to ${name}` });
const removeButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `Remove ${name}` });
const holders = async (leadId: string) =>
  (await service.from("lead_assignments").select("company_id").eq("lead_id", leadId)).data!.length;

test("a lead is assigned to three companies and no more, then one is taken back", async ({ page }) => {
  const one = await lead();
  const [a, b, c, d] = [
    await company("Alder"),
    await company("Birch"),
    await company("Cedar"),
    await company("Dogwood"),
  ];
  await signIn(page, ui.email);
  await page.goto(`/admin/matching?lead=${one.id}`);
  await expect(page.getByRole("heading", { name: "Customer matching" })).toBeVisible();
  await expect(page.getByText("3 spots left")).toBeVisible();

  for (const firm of [a, b, c]) {
    await assignButton(page, firm.name).click();
    await expect(removeButton(page, firm.name)).toBeVisible();
  }
  await expect(spots(page)).toContainText(a.name);
  await expect(spots(page)).toContainText("Assigned, not sent");
  await expect(row(page, d.name)).toContainText("All three spots are taken");
  await expect(assignButton(page, d.name)).toHaveCount(0);
  expect(await holders(one.id)).toBe(3);

  await page.goto("/admin/leads");
  await expect(
    page.getByRole("link", { name: `3 of 3 spots used. Match ${one.name}` }),
  ).toBeVisible();
  await page.getByRole("link", { name: `3 of 3 spots used. Match ${one.name}` }).click();

  await removeButton(page, b.name).click();
  await expect(assignButton(page, b.name)).toBeVisible();
  await expect(assignButton(page, d.name)).toBeVisible();
  await expect(page.getByText("1 spot left")).toBeVisible();
  expect(await holders(one.id)).toBe(2);
});

test("each company that can't take the lead says why", async ({ page }) => {
  const one = await lead();
  const office = await company("Office only", ["office"]);
  const blocked = await company("Blocked");
  await api.client.rpc("set_company_block", {
    p_company_id: blocked.id,
    p_blocked: true,
    p_reason: "Test",
  });
  const away = await company("Away");
  const fairfax = await service.from("counties").select("id").eq("name", "Fairfax").single();
  await saveSettings(away.client, { p_counties: [], p_waitlist: [fairfax.data!.id] });
  const paused = await company("Paused");
  await subscribe(paused.id, { status: "past_due", past_due_since: "2026-01-01T00:00:00Z" });
  const unpaid = await company("Unpaid");
  await service.from("company_subscriptions").delete().eq("company_id", unpaid.id);

  await signIn(page, ui.email);
  await page.goto(`/admin/matching?lead=${one.id}`);
  for (const [firm, reason] of [
    [office, "Doesn't do medical cleaning"],
    [blocked, "Company is blocked"],
    [away, "Outside service area"],
    [paused, "Subscription is paused"],
    [unpaid, "No active subscription"],
  ] as const) {
    await expect(row(page, firm.name)).toContainText(reason);
    await expect(assignButton(page, firm.name)).toHaveCount(0);
  }
});

test("a page that is behind changes nothing and catches up", async ({ page }) => {
  const one = await lead();
  const firms = [await company("Elm"), await company("Fir"), await company("Gum")];
  const late = await company("Holly");
  await signIn(page, ui.email);
  await page.goto(`/admin/matching?lead=${one.id}`);
  await expect(assignButton(page, late.name)).toBeVisible();

  // Someone else fills the lead meanwhile.
  const seen = (await service.from("leads").select("updated_at").eq("id", one.id).single()).data!;
  for (const firm of firms) {
    const { data } = await api.client.rpc("assign_lead", {
      p_lead_id: one.id,
      p_company_id: firm.id,
      p_version: seen.updated_at,
    });
    expect(data).toBe("assigned");
  }
  await assignButton(page, late.name).click();
  await expect(row(page, late.name).getByRole("alert")).toContainText(
    "All three spots are taken",
  );
  await expect(removeButton(page, firms[0].name)).toBeVisible();
  expect(await holders(one.id)).toBe(3);
});

test("assigning and removing work from the keyboard, keeping focus", async ({ page }) => {
  const one = await lead();
  const firm = await company("Keys");
  await signIn(page, ui.email);
  await page.goto(`/admin/matching?lead=${one.id}`);

  await assignButton(page, firm.name).focus();
  await page.keyboard.press("Enter");
  await expect(removeButton(page, firm.name)).toBeFocused();
  await expect(row(page, firm.name).getByRole("status")).toHaveText(`Assigned to ${firm.name}.`);
  await page.keyboard.press("Enter");
  await expect(assignButton(page, firm.name)).toBeFocused();
  expect(await holders(one.id)).toBe(0);
});

test("a blocked company's spot is freed and the screen says why", async ({ page }) => {
  const one = await lead();
  const firm = await company("Juniper");
  const seen = (await service.from("leads").select("updated_at").eq("id", one.id).single()).data!;
  await api.client.rpc("assign_lead", {
    p_lead_id: one.id,
    p_company_id: firm.id,
    p_version: seen.updated_at,
  });
  await api.client.rpc("set_company_block", {
    p_company_id: firm.id,
    p_blocked: true,
    p_reason: "Test",
  });
  await signIn(page, ui.email);
  await page.goto(`/admin/matching?lead=${one.id}`);
  await expect(page.getByRole("list", { name: "Removed automatically" })).toContainText(
    `Removed ${firm.name}`,
  );
  await expect(page.getByRole("list", { name: "Removed automatically" })).toContainText(
    "the company was blocked",
  );
  await expect(page.getByText("3 spots left")).toBeVisible();
});

test("a sent lead can be fixed or marked incorrect, but not set aside or taken back", async ({
  page,
}) => {
  const one = await lead();
  const firm = await company("Larch");
  const seen = (await service.from("leads").select("updated_at").eq("id", one.id).single()).data!;
  await api.client.rpc("assign_lead", {
    p_lead_id: one.id,
    p_company_id: firm.id,
    p_version: seen.updated_at,
  });
  expect(
    ownerUpdate(
      "lead_assignments",
      { delivered_at: new Date().toISOString() },
      { lead_id: one.id, company_id: firm.id },
    ).error,
  ).toBeNull();

  await signIn(page, ui.email);
  await page.goto(`/admin/matching?lead=${one.id}`);
  await expect(row(page, firm.name)).toContainText("Sent ");
  await expect(removeButton(page, firm.name)).toHaveCount(0);

  await page.goto(`/admin/research/${one.permitId}`);
  await page.getByRole("button", { name: "Reopen lead" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("keep their copy as sent");
  await page.getByLabel("Why you're reopening it").fill("Fixing the title");
  await page.getByRole("alertdialog").getByRole("button", { name: "Reopen lead" }).click();
  await expect(page.getByText("Returned to research.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Move to Early Watch" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark not relevant" })).toHaveCount(0);

  await page.getByRole("button", { name: "Mark incorrect" }).click();
  await page.getByLabel("What is wrong").fill("Never opened");
  await page.getByRole("alertdialog").getByRole("button", { name: "Mark incorrect" }).click();
  await expect(page.getByText("Marked incorrect.", { exact: true })).toBeVisible();
  await expect(page.getByText("so it stays marked incorrect")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reopen lead" })).toHaveCount(0);

  await page.goto(`/admin/matching?lead=${one.id}`);
  await expect(page.getByText("This lead can't be matched")).toBeVisible();
});

test("the matching screen fits every width", async ({ page }) => {
  const one = await lead(`${RUN} A Deliberately Long Practice Name For A Narrow Screen`);
  const holder = await company("A Cleaning Company With A Very Long Name Indeed");
  await company("Maple");
  const seen = (await service.from("leads").select("updated_at").eq("id", one.id).single()).data!;
  await api.client.rpc("assign_lead", {
    p_lead_id: one.id,
    p_company_id: holder.id,
    p_version: seen.updated_at,
  });
  await signIn(page, ui.email);

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, label] of [
      [`/admin/matching?lead=${one.id}`, "matching"],
      ["/admin/leads", "matching-leads"],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(page), `${label} at ${width}`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) {
        await page.screenshot({ path: `${process.env.SHOTS}/${label}-${width}.png`, fullPage: true });
      }
    }
  }
});

test("customers and visitors can't reach matching", async ({ page }) => {
  await page.goto("/admin/matching");
  await expect(page).toHaveURL(/\/login/);
  const customer = await company("Nosy");
  await signIn(page, customer.email, "/dashboard");
  await page.goto("/admin/matching");
  await expect(page).not.toHaveURL(/\/admin\/matching/);
});
