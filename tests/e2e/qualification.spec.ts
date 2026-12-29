import { expect, test, type Page } from "@playwright/test";
import {
  cleanUp,
  completeDraft,
  createAdmin,
  PASSWORD,
  qualifyPermit,
  retirePermits,
  serviceClient,
  signUpConfirmed,
} from "../helpers/supabase";
import { addPermit, overflow, signIn } from "../helpers/browser";
import { ownerUpdate } from "../helpers/database";

// Fictional records in a throwaway local database, removed afterwards.
const RUN = `E2Q-${Date.now()}`;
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

/** A permit on its own street, with a number and business name to find it by. */
async function fresh() {
  const n = next++;
  const number = `${RUN}-${n}`;
  return {
    id: await addPermit(number, `${n} ${RUN} Lane`, "Sterling"),
    number,
    name: `Larkspur Dental ${RUN}-${n}`,
  };
}

/** Saved research that meets all nine, ready for the button. */
async function ready() {
  const permit = await fresh();
  const { error } = await admin.client.rpc("save_research", {
    p_permit_id: permit.id,
    p_version: null as never,
    p_values: completeDraft(permit.name),
  });
  if (error) throw error;
  return permit;
}

const research = (page: Page, id: string) => page.goto(`/admin/research/${id}`);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("alertdialog");
const confirm = (page: Page, name: string) => dialog(page).getByRole("button", { name }).click();
const statusOf = async (id: string) =>
  (await service.from("permits").select("research_status").eq("id", id).single()).data!
    .research_status;

test("a researched lead is qualified, listed, marked incorrect and reopened", async ({ page }) => {
  const { id, name, number } = await ready();
  await signIn(page, admin.email);
  await research(page, id);

  // Unsaved edits hold the decision back until they are saved or undone.
  await expect(button(page, "Qualify lead")).toBeEnabled();
  await page.getByLabel("Who to ask for").fill("Facilities manager");
  await expect(button(page, "Qualify lead")).toBeDisabled();
  await expect(button(page, "Move to Early Watch")).toBeDisabled();
  await page.getByLabel("Who to ask for").fill("Practice manager");
  await button(page, "Qualify lead").click();

  await expect(page.getByText("Lead qualified.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Qualified", exact: true })).toBeVisible();
  await expect(page.getByLabel("Business name")).toHaveCount(0);
  await expect(page.getByText("703-555-0112 (verified")).toBeVisible();
  expect(await statusOf(id)).toBe("qualified");

  await page.goto("/admin/leads");
  const row = page.getByRole("row").filter({ hasText: number });
  await expect(row).toContainText(name);
  await row.getByRole("button", { name: `Mark incorrect: ${name}` }).click();
  await confirm(page, "Mark incorrect");
  await expect(dialog(page).getByText("Give a reason.")).toBeVisible();
  await dialog(page).getByLabel("What is wrong").fill("The business never moved in.");
  await confirm(page, "Mark incorrect");
  await expect(page.getByText("Marked incorrect.")).toBeVisible();
  await expect(page.getByRole("table", { name: "Marked incorrect" })).toContainText(
    "The business never moved in.",
  );
  await expect(page.getByRole("button", { name: `Mark incorrect: ${name}` })).toHaveCount(0);

  await research(page, id);
  await expect(page.getByText("It no longer counts.")).toBeVisible();
  await button(page, "Reopen lead").click();
  await confirm(page, "Reopen lead");
  await expect(dialog(page).getByText("Give a reason.")).toBeVisible();
  await dialog(page).getByLabel("Why you're reopening it").fill("They moved in after all.");
  await confirm(page, "Reopen lead");

  await expect(page.getByText("Returned to research.").first()).toBeVisible();
  await expect(page.getByLabel("Business name")).toHaveValue(name);
  const history = page.getByRole("region", { name: "Research history" }).getByRole("listitem");
  await expect(history).toContainText([
    "Returned to research",
    "Marked incorrect",
    "Qualified",
  ]);
  await expect(history.first()).toContainText("They moved in after all.");
});

test("a permit waits in Early Watch, then is set aside and brought back", async ({ page }) => {
  const { id, number } = await fresh();
  await signIn(page, admin.email);
  await research(page, id);

  // Nothing has been researched, so no business is needed.
  await expect(button(page, "Qualify lead")).toBeDisabled();
  await button(page, "Move to Early Watch").click();
  await confirm(page, "Move to Early Watch");
  await expect(dialog(page).getByText("Say what you're waiting for.")).toBeVisible();
  await expect(dialog(page).getByText("Choose a date to check again.")).toBeVisible();
  await dialog(page).getByLabel("Why it's waiting").fill("Tenant not named yet.");
  await dialog(page).getByLabel("Estimated opening").fill("Spring 2027");
  await dialog(page).getByLabel("Check again on").fill("2020-01-01");
  await confirm(page, "Move to Early Watch");
  await expect(dialog(page).getByText("Choose today or a later date.")).toBeVisible();
  await dialog(page).getByLabel("Check again on").fill("2099-03-01");
  await confirm(page, "Move to Early Watch");
  await expect(page.getByText("Saved to Early Watch.")).toBeVisible();

  await page.goto("/admin/early-watch");
  const row = page.getByRole("row").filter({ hasText: number });
  await expect(row).toContainText("Tenant not named yet.");
  await expect(row).toContainText("Estimate");
  await expect(row).toContainText("Mar 1, 2099");
  await expect(row).not.toContainText("Due");

  // A date that has come round is marked. Time can't be moved, so the row is.
  expect(ownerUpdate("early_watch", { recheck_on: "2026-01-01" }, { permit_id: id }).error).toBeNull();
  await page.reload();
  await expect(row).toContainText("Due");

  await row.getByRole("link").click();
  await button(page, "Change details").click();
  await expect(dialog(page).getByLabel("Why it's waiting")).toHaveValue("Tenant not named yet.");
  await dialog(page).getByLabel("Check again on").fill("2099-04-01");
  await confirm(page, "Save details");
  await expect(page.getByText("Apr 1, 2099")).toBeVisible();

  await button(page, "Mark not relevant").click();
  await dialog(page).getByLabel("Why it isn't relevant").fill("Turned out to be residential.");
  await confirm(page, "Mark not relevant");
  await expect(page.getByText("Marked not relevant.").first()).toBeVisible();
  expect(await statusOf(id)).toBe("not_relevant");

  await button(page, "Return to research").click();
  await confirm(page, "Return to research");
  await expect(page.getByLabel("Business name")).toBeVisible();
  expect(await statusOf(id)).toBe("in_research");
});

test("the newer of two leads at one location is refused, with a way to the other", async ({
  page,
}) => {
  const older = await ready();
  const newer = await fresh();
  const save = async () => {
    const link = await service
      .from("lead_permits")
      .select("lead:leads!lead_permits_lead_id_fkey(updated_at)")
      .eq("permit_id", newer.id)
      .maybeSingle();
    await admin.client.rpc("save_research", {
      p_permit_id: newer.id,
      p_version: (link.data?.lead.updated_at ?? null) as never,
      p_values: completeDraft(older.name),
    });
  };
  await save();
  const address = (await service.from("permits").select("address").eq("id", older.id).single())
    .data!.address;
  const version = (await service.from("permits").select("updated_at").eq("id", newer.id).single())
    .data!.updated_at;
  const corrected = await admin.client.rpc("correct_permit", {
    p_id: newer.id,
    p_version: version,
    p_reason: "Wrong street",
    p_values: { address },
  });
  expect(corrected.data).toBe("corrected");
  await save();

  await signIn(page, admin.email);
  await research(page, newer.id);
  await expect(page.getByText("Possible duplicate lead")).toBeVisible();
  await button(page, "Qualify lead").click();
  const refusal = page.getByRole("alert").filter({ hasText: "Not qualified" });
  await expect(refusal).toContainText("already a lead for this business at this location");
  await refusal.getByRole("link", { name: "Open that lead" }).click();
  await expect(page).toHaveURL(`/admin/research/${older.id}`);
  expect(await statusOf(newer.id)).toBe("in_research");
});

test("a decision made on an out-of-date page changes nothing", async ({ page }) => {
  const { id } = await ready();
  await signIn(page, admin.email);
  await research(page, id);
  await expect(button(page, "Qualify lead")).toBeEnabled();
  // Someone else reaches the decision first.
  await qualifyPermit(admin.client, id);
  await button(page, "Qualify lead").click();
  await expect(page.getByRole("alert").filter({ hasText: "Nothing was changed" })).toBeVisible();
});

test("a correction returns a qualified lead to research and says why", async ({ page }) => {
  const { id } = await fresh();
  await qualifyPermit(admin.client, id);
  await signIn(page, admin.email);
  await page.goto(`/admin/permits/${id}/edit`);
  await expect(page.getByText("This lead is qualified.")).toBeVisible();
  await page.getByLabel("Property address").fill(`900 ${RUN} Moved Lane`);
  await page.getByLabel(/reason/i).fill("The county had the wrong address.");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("Correction saved.")).toBeVisible();

  await research(page, id);
  const history = page.getByRole("region", { name: "Research history" }).getByRole("listitem");
  await expect(history.first()).toContainText("Returned to research by a permit correction");
  await expect(history.first()).toContainText("The county had the wrong address.");
  await expect(button(page, "Qualify lead")).toBeDisabled();
});

test("a lead in a county that isn't live can be qualified, with a warning", async ({ page }) => {
  const county = (await service.from("counties").select("id").eq("name", "Fairfax").single()).data!;
  const authority = await service
    .from("permit_authorities")
    .upsert(
      {
        name: "Fictional Fairfax authority (tests)",
        county_id: county.id,
        active: true,
        source_url: "https://x.test.example",
      },
      { onConflict: "name" },
    )
    .select("id")
    .single();
  if (authority.error) throw authority.error;
  const permit = await service
    .from("permits")
    .insert({
      permit_number: `${RUN}-fairfax`,
      issuing_authority_id: authority.data.id,
      address: `1 ${RUN} Far Road`,
      city: "Fairfax",
      county_id: county.id,
      project_type: "tenant_improvement",
      issue_date: "2026-02-24",
      description: "Automated test record.",
      source_url: "https://records.example.com/1",
    })
    .select("id")
    .single();
  await service.from("permit_authorities").update({ active: false }).eq("id", authority.data.id);
  if (permit.error) throw permit.error;
  await qualifyPermit(admin.client, permit.data.id, `Far Practice ${RUN}`);

  await signIn(page, admin.email);
  await research(page, permit.data.id);
  await expect(page.getByText("Fairfax County isn't live yet")).toBeVisible();
  await page.goto("/admin/leads");
  await expect(page.getByRole("row").filter({ hasText: `${RUN}-fairfax` })).toContainText(
    "no customer can receive it",
  );
});

test("the new screens fit every width", async ({ page }) => {
  const done = await fresh();
  await qualifyPermit(admin.client, done.id, `A Deliberately Long Practice Name ${RUN}`);
  const waiting = await fresh();
  await admin.client.rpc("set_research_aside", {
    p_permit_id: waiting.id,
    p_version: (await service.from("permits").select("updated_at").eq("id", waiting.id).single()).data!
      .updated_at,
    p_status: "early_watch",
    p_values: {
      waitingReason: "A long explanation of what is being waited for before anyone calls them.",
      estimatedOpening: "Early summer 2027",
      recheckOn: "2099-03-01",
    },
  });
  const draft = await ready();
  await signIn(page, admin.email);

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [label, path] of [
      ["leads", "/admin/leads"],
      ["early-watch", "/admin/early-watch"],
      ["qualified", `/admin/research/${done.id}`],
      ["waiting", `/admin/research/${waiting.id}`],
      ["ready", `/admin/research/${draft.id}`],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflow(page), `${label} at ${width}`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) {
        await page.screenshot({ path: `${process.env.SHOTS}/${label}-${width}.png`, fullPage: true });
      }
    }
    // A short phone screen is the hardest fit for the longest dialog.
    if (width === 390) await page.setViewportSize({ width, height: 560 });
    await page.goto(`/admin/research/${draft.id}`);
    await button(page, "Move to Early Watch").click();
    await dialog(page).getByRole("button", { name: "Cancel" }).scrollIntoViewIfNeeded();
    await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeInViewport();
    const box = (await dialog(page).boundingBox())!;
    expect(box.x, `dialog at ${width}`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y, `dialog top at ${width}`).toBeGreaterThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({
      path: `${process.env.SHOTS}/dialog-${width}.png`,
      animations: "disabled",
    });
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
  }
});

test("customers and visitors can't reach the new screens", async ({ page }) => {
  const customer = await signUpConfirmed({ full_name: "Casey", company_name: `${RUN} Cleaning` });
  users.push(customer.userId);
  for (const path of ["/admin/leads", "/admin/early-watch"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
  await page.getByLabel("Email").fill(customer.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/dashboard");
  for (const path of ["/admin/leads", "/admin/early-watch"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/no-access");
  }
});
