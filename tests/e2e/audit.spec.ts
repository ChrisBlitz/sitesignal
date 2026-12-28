import { expect, test, type Page } from "@playwright/test";
import {
  cleanUp,
  completeDraft,
  createAdmin,
  qualifyPermit,
  retirePermits,
  serviceClient,
} from "../helpers/supabase";
import { addPermit, overflow, signIn } from "../helpers/browser";

// The screen findings of the M9 audit. Fictional records in a throwaway local database.
const RUN = `E2A-${Date.now()}`;
const service = serviceClient();
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let next = 0;

test.beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

/** A permit on its own street unless one is given. */
async function fresh(address?: string) {
  const n = next++;
  const number = `${RUN}-${n}`;
  const street = address ?? `${n} ${RUN} Court`;
  return {
    id: await addPermit(number, street, "Sterling"),
    number,
    street,
    name: `Juniper Clinic ${RUN}-${n}`,
  };
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("alertdialog");
const research = (page: Page, id: string, query = "") =>
  page.goto(`/admin/research/${id}${query}`);

async function markIncorrect(permitId: string) {
  const { data } = await service
    .from("lead_permits")
    .select("lead:leads!lead_permits_lead_id_fkey(id, updated_at)")
    .eq("permit_id", permitId)
    .single();
  const result = await admin.client.rpc("mark_lead_incorrect", {
    p_lead_id: data!.lead.id,
    p_version: data!.lead.updated_at,
    p_reason: "The business never moved in.",
  });
  expect(result.data).toBe("saved");
}

test("an incorrect lead is shown as Incorrect everywhere, never as Qualified", async ({ page }) => {
  const permit = await fresh();
  await qualifyPermit(admin.client, permit.id, permit.name);
  await markIncorrect(permit.id);
  await signIn(page, admin.email);

  await page.goto(`/admin/permits?q=${permit.number}`);
  const row = page.getByRole("row").filter({ hasText: permit.number });
  await expect(row).toContainText("Incorrect");
  await expect(row).not.toContainText("Qualified");
  await page.goto(`/admin/permits?q=${permit.number}&status=incorrect`);
  await expect(row).toBeVisible();
  await page.goto(`/admin/permits?q=${permit.number}&status=qualified`);
  await expect(page.getByRole("row").filter({ hasText: permit.number })).toHaveCount(0);

  for (const path of [
    `/admin/permits/${permit.id}`,
    `/admin/permits/${permit.id}/edit`,
    `/admin/research/${permit.id}`,
  ]) {
    await page.goto(path);
    await expect(page.getByRole("main")).toContainText(/incorrect/i);
    await expect(page.getByRole("main")).not.toContainText("This lead is qualified");
  }
  await expect(page.getByRole("heading", { name: "Incorrect", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Qualified", exact: true })).toHaveCount(0);
});

test("a qualified lead shows its optional details and where things were found", async ({ page }) => {
  const permit = await fresh();
  const draft = completeDraft(permit.name);
  const saved = await admin.client.rpc("save_research", {
    p_permit_id: permit.id,
    p_version: null as never,
    p_values: {
      ...draft,
      contacts: {
        ...draft.contacts,
        phone: { ...draft.contacts.phone, sourceUrl: "https://directory.example.com/juniper" },
      },
      details: { squareFootage: { value: "4,200 sq ft", source: "permit" } },
    },
  });
  expect(saved.error).toBeNull();
  const lead = (
    await service
      .from("lead_permits")
      .select("lead:leads!lead_permits_lead_id_fkey(id, updated_at)")
      .eq("permit_id", permit.id)
      .single()
  ).data!.lead;
  const qualified = await admin.client.rpc("qualify_lead", {
    p_lead_id: lead.id,
    p_version: lead.updated_at,
  });
  expect(qualified.data).toEqual({ status: "qualified" });
  await signIn(page, admin.email);
  await research(page, permit.id);

  const facts = page.getByRole("region", { name: "Research", exact: true });
  await expect(facts).toContainText("Square footage");
  await expect(facts).toContainText("4,200 sq ft");
  await expect(facts.getByRole("link", { name: /Where it was found/ })).toHaveAttribute(
    "href",
    "https://directory.example.com/juniper",
  );
});

test("a success message goes once it stops being true", async ({ page }) => {
  const permit = await fresh();
  await qualifyPermit(admin.client, permit.id, permit.name);
  await signIn(page, admin.email);
  await research(page, permit.id, "?done=qualified");
  await expect(page.getByText("Lead qualified.")).toBeVisible();

  await markIncorrect(permit.id);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Incorrect", exact: true })).toBeVisible();
  await expect(page.getByText("Lead qualified.")).toHaveCount(0);
});

test("the conflict warning fits a lead that is already qualified", async ({ page }) => {
  const older = await fresh();
  await qualifyPermit(admin.client, older.id, older.name);
  // A second lead for the same business, elsewhere, then corrected onto the same address.
  const newer = await fresh();
  await admin.client.rpc("save_research", {
    p_permit_id: newer.id,
    p_version: null as never,
    p_values: completeDraft(older.name),
  });
  const { data } = await service.from("permits").select("updated_at").eq("id", newer.id).single();
  const corrected = await admin.client.rpc("correct_permit", {
    p_id: newer.id,
    p_version: data!.updated_at,
    p_reason: "Wrong street",
    p_values: { address: older.street },
  });
  expect(corrected.data).toBe("corrected");

  await signIn(page, admin.email);
  await research(page, older.id);
  await expect(page.getByText("This lead is already qualified.")).toBeVisible();
  await expect(page.getByText("This lead can't be qualified")).toHaveCount(0);
});

test("a permit is added to a decided lead only here, and only after confirming", async ({
  page,
}) => {
  const first = await fresh(`${next} ${RUN} Plaza, Suite 100`);
  await qualifyPermit(admin.client, first.id, first.name);
  const elsewhere = await fresh(first.street.replace("Suite 100", "Suite 200"));
  const same = await fresh(first.street);
  await signIn(page, admin.email);

  await research(page, elsewhere.id);
  const similar = page.getByRole("region", { name: "Possibly the same business" });
  await expect(similar).toContainText("Qualified");
  await expect(similar).toContainText("A different location, so this permit needs its own lead.");
  await expect(similar.getByRole("button")).toHaveCount(0);

  await research(page, same.id);
  await similar.getByRole("button", { name: "Add this permit to it" }).click();
  await expect(dialog(page)).toContainText("is Qualified. This permit takes that status");
  // With nothing to type, the safe button has the focus.
  await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByLabel("Business name")).toBeVisible();

  await similar.getByRole("button", { name: "Add this permit to it" }).click();
  await dialog(page).getByRole("button", { name: "Add permit" }).click();
  await expect(page.getByRole("heading", { name: "Qualified", exact: true })).toBeVisible();
  // Every permit of the lead shows the same history.
  for (const id of [same.id, first.id]) {
    await research(page, id);
    const history = page.getByRole("region", { name: "Research history" }).getByRole("listitem");
    await expect(history).toContainText(["Permit added", "Qualified"]);
    await expect(history.first()).toContainText(admin.email);
    await expect(history.first()).toContainText(`Added permit ${same.number}`);
  }
});

test("a permit added later shows the reason its lead was set aside", async ({ page }) => {
  const first = await fresh();
  await admin.client.rpc("save_research", {
    p_permit_id: first.id,
    p_version: null as never,
    p_values: completeDraft(first.name),
  });
  const lead = async () =>
    (
      await service
        .from("lead_permits")
        .select("lead:leads!lead_permits_lead_id_fkey(id, updated_at)")
        .eq("permit_id", first.id)
        .single()
    ).data!.lead;
  await admin.client.rpc("set_research_aside", {
    p_permit_id: first.id,
    p_version: (await lead()).updated_at,
    p_status: "not_relevant",
    p_values: { reason: "It is a private home." },
  });
  const later = await fresh(first.street);
  const current = await lead();
  const added = await admin.client.rpc("attach_permit", {
    p_lead_id: current.id,
    p_version: current.updated_at,
    p_permit_id: later.id,
    p_confirmed_status: "not_relevant",
  });
  expect(added.data).toBe("saved");

  await signIn(page, admin.email);
  await research(page, later.id);
  await expect(
    page.getByRole("region", { name: "Not relevant" }).getByText("It is a private home."),
  ).toBeVisible();
  const history = page.getByRole("region", { name: "Research history" }).getByRole("listitem");
  await expect(history).toContainText(["Permit added", "not relevant"]);
});

test("dialogs start in the first field, keep the keyboard and refuse invisible text", async ({
  page,
}) => {
  const permit = await fresh();
  await signIn(page, admin.email);
  await research(page, permit.id);

  for (const [name, first] of [
    ["Move to Early Watch", "Why it's waiting"],
    ["Mark not relevant", "Why it isn't relevant"],
  ]) {
    await button(page, name).focus();
    await page.keyboard.press("Enter");
    await expect(dialog(page).getByLabel(first)).toBeFocused();
    // Tab stays inside.
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press("Tab");
      expect(await dialog(page).evaluate((node) => node.contains(document.activeElement))).toBe(
        true,
      );
    }
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(button(page, name)).toBeFocused();
  }

  await button(page, "Mark not relevant").click();
  await dialog(page).getByLabel("Why it isn't relevant").fill("\u200b\u2060");
  await dialog(page).getByRole("button", { name: "Mark not relevant" }).click();
  await expect(dialog(page).getByText("Give a reason.")).toBeVisible();
});

test("the changed screens fit every width", async ({ page }) => {
  const wrong = await fresh();
  await qualifyPermit(admin.client, wrong.id, `A Deliberately Long Practice Name ${RUN}`);
  await markIncorrect(wrong.id);
  const first = await fresh();
  await qualifyPermit(admin.client, first.id, first.name);
  const same = await fresh(first.street);
  await signIn(page, admin.email);

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [label, path] of [
      ["permits-incorrect", `/admin/permits?q=${wrong.number}&status=incorrect`],
      ["incorrect", `/admin/research/${wrong.id}`],
      ["similar", `/admin/research/${same.id}`],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(page), `${label} at ${width}`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) {
        await page.screenshot({ path: `${process.env.SHOTS}/${label}-${width}.png`, fullPage: true });
      }
    }
    await button(page, "Add this permit to it").click();
    const box = (await dialog(page).boundingBox())!;
    expect(box.x, `dialog at ${width}`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    if (process.env.SHOTS) {
      await page.screenshot({
        path: `${process.env.SHOTS}/attach-${width}.png`,
        animations: "disabled",
      });
    }
    await page.keyboard.press("Escape");
  }
});
