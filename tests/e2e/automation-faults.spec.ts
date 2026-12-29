import { expect, test } from "@playwright/test";
import { makeAdmin, overflow, signIn } from "../helpers/browser";
import { ownerSql, sqlText } from "../helpers/database";
import { fakeResend, SENDING_SECRET } from "../helpers/fake-resend";
import { leadVersion, qualifiedLead, subscribedCompany } from "../helpers/sent-lead";
import { cleanUp, createAdmin, retirePermits, serviceClient } from "../helpers/supabase";

/*
 * Turning automatic delivery on affects every company, so this runs by itself
 * once the other specs have finished.
 */

const RUN = `AUTE-${Date.now()}`;
const users: string[] = [];
let ui: { id: string; email: string };
let api: Awaited<ReturnType<typeof createAdmin>>;
let mail: Awaited<ReturnType<typeof fakeResend>>;

test.beforeAll(async () => {
  mail = await fakeResend();
  const stored = await serviceClient().rpc("set_sending_secret", { p_secret: SENDING_SECRET });
  if (stored.error) throw stored.error;
  ui = await makeAdmin("automation");
  api = await createAdmin();
  users.push(ui.id, api.userId);
});

test.afterAll(async () => {
  await mail.close();
  ownerSql("delete from public.report_pauses where reason = 'Browser test'");
  await retirePermits(RUN);
  await cleanUp(users);
});

test("automatic delivery is turned on, paused for one customer and sent on schedule", async ({
  page,
  request,
}) => {
  const account = await subscribedCompany(`${RUN} Cleaning`, users);
  const lead = await qualifiedLead(api, `${RUN}-1`, `${RUN} Scheduled Practice`);
  const assigned = await api.client.rpc("assign_lead", {
    p_lead_id: lead.id,
    p_company_id: account.id,
    p_version: await leadVersion(lead.id),
  });
  expect(assigned.data).toBe("assigned");
  // A period that began 20 days ago, so the first report is due on any date this runs.
  const day = 86_400_000;
  const moved = await serviceClient()
    .from("billing_periods")
    .update({
      starts_at: new Date(Date.now() - 20 * day).toISOString(),
      ends_at: new Date(Date.now() + 10 * day).toISOString(),
    })
    .eq("company_id", account.id);
  expect(moved.error).toBeNull();
  // Other specs' companies stay out of it.
  ownerSql(
    `insert into public.report_pauses (company_id, reason)
     select id, 'Browser test' from public.companies where id <> ${sqlText(account.id)}
     on conflict do nothing`,
  );
  const run = () =>
    request.get("/api/cron/reports", {
      headers: { authorization: "Bearer a scheduler secret used only by tests" },
    });
  const shot = async (name: string) => {
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await overflow(page), `${name} at ${width}`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) {
        await page.screenshot({ path: `${process.env.SHOTS}/m24-${name}-${width}.png`, fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  /** Gives the reason a change asks for. */
  const confirm = async (button: string, choice: string) => {
    await page.getByRole("button", { name: button }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel("Why?").fill("Browser test");
    await dialog.getByRole("button", { name: choice }).click();
    await expect(dialog).toHaveCount(0);
  };

  expect((await request.get("/api/cron/reports")).status()).toBe(401);
  await signIn(page, ui.email);
  // Paused first, so turning delivery on can't send to this customer yet.
  await page.goto(`/admin/reports/${account.id}`);
  await confirm("Pause automatic delivery", "Pause");
  await expect(page.getByRole("heading", { name: /is paused for this customer/ })).toBeVisible();
  await shot("paused");

  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { name: "Automatic delivery: off" })).toBeVisible();
  await confirm("Turn on automatic delivery", "Turn on");
  try {
    await expect(page.getByRole("heading", { name: "Automatic delivery: on" })).toBeVisible();
    await page.goto(`/admin/reports/${account.id}`);
    await confirm("Resume automatic delivery", "Resume");
    const answer = await run();
    expect(answer.status()).toBe(200);
    expect(await answer.json()).toMatchObject({ result: "ran", enabled: true });
    await run();
  } finally {
    await page.goto("/admin/reports");
    await confirm("Turn off automatic delivery", "Turn off");
  }
  expect(mail.deliveredTo(account.email)).toHaveLength(1);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await shot("overview");
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { name: "Automatic delivery: off" })).toBeVisible();
  await shot("automation");

  const sent = JSON.parse(mail.deliveredTo(account.email)[0].body) as { text: string };
  const path = /http:\/\/localhost:3100(\/reports\/[0-9a-f]{32})/.exec(sent.text)![1];
  await page.context().clearCookies();
  await signIn(page, account.email, "/dashboard");
  await page.goto(path);
  await expect(page.getByRole("heading", { name: lead.name })).toBeVisible();
  await expect(page.getByText(/^Prepared [A-Z]/)).toBeVisible();
  await shot("customer-report");
});
