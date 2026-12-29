import { expect, test, type Page } from "@playwright/test";
import { addPermit, makeAdmin, overflow, signIn } from "../helpers/browser";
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
const RUN = `QUE-${Date.now()}`;
const users: string[] = [];
let ui: { id: string; email: string };
let api: Awaited<ReturnType<typeof createAdmin>>;
let next = 0;

test.beforeAll(async () => {
  ui = await makeAdmin("queue");
  api = await createAdmin();
  users.push(ui.id, api.userId);
});

test.afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

async function draft(label: string, over: Record<string, unknown> = {}) {
  const n = next++;
  const name = `${RUN} ${label}`;
  const permitId = await addPermit(`${RUN}-${n}`, `${400 + n} ${RUN} Ave`, "Ashburn");
  const saved = await api.client.rpc("save_research", {
    p_permit_id: permitId,
    p_version: null as never,
    p_values: { ...completeDraft(name), ...over },
  });
  if (saved.error) throw saved.error;
  return { id: (saved.data as { leadId: string }).leadId, permitId, name };
}

/** A company whose billing period ends tomorrow, so it is suggested ahead of others. */
async function company(label: string) {
  const name = `${RUN} ${label}`;
  const account = await signUpConfirmed({ full_name: "Owner", company_name: name }, undefined, {
    onboard: false,
  });
  users.push(account.userId);
  const saved = await saveSettings(account.client, { p_specialties: ["office", "medical"] });
  if (saved.error) throw saved.error;
  const { data } = await account.client.from("companies").select("id").single();
  const tomorrow = new Date(Date.now() + 86_400_000);
  tomorrow.setUTCMonth(tomorrow.getUTCMonth() - 1);
  await subscribe(data!.id, { anchor_date: tomorrow.toISOString().slice(0, 10) });
  return { ...account, id: data!.id, name };
}

const card = (page: Page, name: string) => page.getByRole("article", { name, exact: true });

test("a lead is approved from the queue with its evidence, then given to a company", async ({
  page,
}) => {
  const one = await draft("Ready Clinic");
  const firms = [await company("A"), await company("B"), await company("C")];
  await signIn(page, ui.email);
  await page.getByRole("link", { name: "Work queue" }).click();
  await page.goto("/admin/queue?view=ready");

  const lead = card(page, one.name);
  await lead.getByText("9 of 9 requirements met").click();
  await expect(lead).toContainText("verified by phone call");
  await expect(lead).toContainText("Not qualified yet");
  await lead.getByRole("button", { name: `Approve as qualified: ${one.name}` }).click();
  await expect(card(page, one.name)).toHaveCount(0);

  // Two of the three spots are taken first, so only one company is suggested.
  for (const firm of firms.slice(0, 2)) {
    const seen = (await service.from("leads").select("updated_at").eq("id", one.id).single()).data!;
    const { data } = await api.client.rpc("assign_lead", {
      p_lead_id: one.id,
      p_company_id: firm.id,
      p_version: seen.updated_at,
    });
    expect(data).toBe("assigned");
  }
  await page.goto("/admin/queue?view=match");
  const waiting = card(page, one.name);
  await expect(waiting.getByRole("list", { name: /Suggested companies/ })).toContainText(firms[2].name);
  await waiting.getByRole("button", { name: /^Assign suggested/ }).click();
  await expect(card(page, one.name)).toHaveCount(0);
  const held = await service.from("lead_assignments").select("company_id").eq("lead_id", one.id);
  expect(held.data!.map((a) => a.company_id)).toContain(firms[2].id);
});

test("missing information and concerns are shown, and a concern can be checked", async ({ page }) => {
  const short = await draft("Short Clinic", { askForTitle: "" });
  const doubted = await draft("Doubted Clinic");
  const added = await api.client.rpc("add_business_candidate", {
    p_permit_id: doubted.permitId,
    p_business_id: null as never,
    p_values: { name: doubted.name, role: "unknown" },
  });
  const { candidateId } = added.data as { candidateId: string };
  const candidate = (await service.from("business_candidates").select("updated_at").eq("id", candidateId).single())
    .data!;
  const rejected = await api.client.rpc("decide_business_candidate", {
    p_candidate_id: candidateId,
    p_version: candidate.updated_at,
    p_status: "rejected",
    p_role: "unknown",
    p_note: "Wrong tenant",
  });
  expect(rejected.data).toBe("saved");
  await signIn(page, ui.email);

  await page.goto("/admin/queue?view=missing");
  await expect(card(page, short.name).getByRole("list", { name: /^Missing/ })).toContainText(
    "Someone to ask for",
  );
  await expect(card(page, short.name).getByRole("button", { name: /Approve/ })).toHaveCount(0);

  await page.goto(`/admin/research/${doubted.permitId}`);
  await expect(page.getByRole("list", { name: `Concerns: ${doubted.name}` })).toContainText(
    "Wrong tenant",
  );

  await page.goto("/admin/queue?view=review");
  const lead = card(page, doubted.name);
  await expect(lead.getByRole("button", { name: /Approve/ })).toHaveCount(0);
  await lead.getByRole("button", { name: /^Mark checked/ }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Mark checked" }).click();
  await expect(dialog).toContainText("Say what you checked.");
  await dialog.getByLabel("What did you check?").fill("Phoned them; they are there");
  await dialog.getByRole("button", { name: "Mark checked" }).click();
  // First the dialog: while it is open, nothing behind it can be found by role.
  await expect(dialog).toHaveCount(0);
  await expect(card(page, doubted.name)).toHaveCount(0);

  await page.goto("/admin/queue?view=ready");
  await expect(card(page, doubted.name)).toContainText("Phoned them; they are there");
  await expect(
    card(page, doubted.name).getByRole("button", { name: /Approve as qualified/ }),
  ).toBeVisible();
});

test("the queue fits every width and customers can't open it", async ({ page }) => {
  await draft("Wide Clinic");
  await signIn(page, ui.email);
  for (const width of [320, 390, 768, 1100, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/queue?view=ready");
    await card(page, `${RUN} Wide Clinic`).getByText("requirements met").click();
    expect(await overflow(page), `at ${width}`).toBe(0);
    if (process.env.SHOTS && (width === 390 || width === 1440)) {
      await page.screenshot({ path: `${process.env.SHOTS}/m23-queue-${width}.png`, fullPage: true });
    }
  }

  const customer = await company("D");
  await page.context().clearCookies();
  await signIn(page, customer.email, "/dashboard");
  await page.goto("/admin/queue");
  await expect(page.getByRole("heading", { name: "Work queue" })).toHaveCount(0);
});
