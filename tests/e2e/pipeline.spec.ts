import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { makeAdmin, overflow, signIn } from "../helpers/browser";
import { ownerSql, sqlText } from "../helpers/database";
import { fakeResend, SENDING_SECRET } from "../helpers/fake-resend";
import { subscribedCompany } from "../helpers/sent-lead";
import { cleanUp, createAdmin, qualifyPermit, retirePermits, saveSettings, serviceClient, signUpConfirmed } from "../helpers/supabase";

/*
 * The whole pipeline, run by its own script against stand-ins for the county
 * service, the business listings and the email service. It switches matching and
 * delivery on for everyone, so it runs by itself after every other spec.
 * Every business and number is made up.
 */

const RUN = `PL-${Date.now()}`;
const HOUSE = 10_000 + (Date.now() % 80_000);
const STREET = `${HOUSE} Fictional Loop`;
const users: string[] = [];
const service = serviceClient();
let ui: { id: string; email: string };
let api: Awaited<ReturnType<typeof createAdmin>>;
let mail: Awaited<ReturnType<typeof fakeResend>>;
let county: Server;
let countyUrl: string;
let countyStatus = 200;
let cache: string;

const feature = (number: string, unit: string, description: string) => ({
  attributes: {
    PermitNumber: `${RUN}-${number}`, PermitType: "Building (Commercial)", PermitStatus: "Issued",
    PermitWorkClass: "Tenant Fit-Up", ADDRESSLINE1: String(HOUSE), ADDRESSLINE2: "Fictional", STREETTYPE: "Loop",
    PREDIRECTION: "", POSTDIRECTION: "", UNITORSUITE: unit, CITY: "ASHBURN", DESCRIPTION: description,
    ISSUEDATE: Date.now() - 5 * 86_400_000, SQUAREFEET: 1200, VALUE: 0,
  },
});
const FEATURES = [
  feature("DENTAL", "10", "Tenant fit out for Lantern Test Dental, a dental office"),
  feature("TWO", "20", "Medical office tenant fit out"),
  feature("FOOD", "30", "Tenant fit out for a restaurant"),
  feature("EMPTY", "40", "Office tenant fit out"),
  feature("HOME", "50", "APARTMENT/1BR-A"),
  feature("DENTAL", "10", "Tenant fit out for Lantern Test Dental, a dental office"),
];

const place = (name: string, unit: string, phone: string) => ({
  id: `${RUN}-${name}`,
  operating_status: "open",
  names: { primary: name },
  addresses: [{ freeform: `${STREET} Suite ${unit}`, locality: "Ashburn", postcode: "20147", region: "VA" }],
  phones: [phone],
  websites: [],
  emails: [],
  taxonomy: { hierarchy: ["health_care", "outpatient_care_facility", "dental_clinic"] },
  sources: [{ property: "", dataset: "meta", license: "CDLA-Permissive-2.0", update_time: "2026-01-01" }],
});

test.beforeAll(async () => {
  cache = mkdtempSync(join(tmpdir(), "sitesignal-pipeline-"));
  const places = [
    place("Lantern Test Dental", "10", "703-555-0161"),
    place("Pretend Pediatrics", "20", "703-555-0162"),
    place("Invented Family Medicine", "20", "703-555-0163"),
  ];
  writeFileSync(join(cache, "overture.geojsonl"), places.map((p) => JSON.stringify(p)).join("\n"));
  writeFileSync(join(cache, "overture.geojsonl.release"), "2026-01-01.0");
  writeFileSync(
    join(cache, "nppes.json"),
    JSON.stringify([
      {
        number: "1999999999",
        basic: { organization_name: "Lantern Test Dental", last_updated: "2026-01-01", status: "A" },
        addresses: [{ address_1: STREET, address_2: "Suite 10", address_purpose: "LOCATION", city: "Ashburn", state: "VA", postal_code: "20147", telephone_number: "703-555-0161" }],
        taxonomies: [{ code: "1223G0001X", desc: "Dentist", primary: true }],
      },
    ]),
  );
  writeFileSync(
    join(cache, "loudoun-business.json"),
    JSON.stringify({
      activeAsOf: "2026-01-01",
      active: [{ legalName: "LANTERN TEST DENTAL PLLC", tradeName: "", address: `${STREET} STE 10`, city: "ASHBURN", zip: "20147" }],
      new: [],
    }),
  );
  // Earlier specs' listings would make these small files look like a shrunken source.
  for (const provider of ["overture", "nppes", "loudoun"]) {
    const cleared = await service.rpc("load_source_snapshot", {
      p_provider: provider, p_release: "test", p_license: "test", p_raw_count: 0, p_rows: [], p_force: true,
      p_checksum: "0".repeat(64),
    });
    expect(cleared.error).toBeNull();
  }

  county = createServer((_request, response) => {
    response.writeHead(countyStatus, { "content-type": "application/json" });
    response.end(JSON.stringify({ features: FEATURES }));
  });
  await new Promise<void>((done) => county.listen(0, "127.0.0.1", done));
  countyUrl = `http://127.0.0.1:${(county.address() as { port: number }).port}/layer`;

  mail = await fakeResend();
  const stored = await service.rpc("set_sending_secret", { p_secret: SENDING_SECRET });
  if (stored.error) throw stored.error;
  ui = await makeAdmin("pipeline");
  api = await createAdmin();
  users.push(ui.id, api.userId);
});

test.afterAll(async () => {
  await mail.close();
  await new Promise((done) => county.close(done));
  rmSync(cache, { recursive: true, force: true });
  ownerSql("delete from public.report_pauses where reason = 'Pipeline test'");
  await retirePermits(RUN);
  await cleanUp(users);
});

/** Runs the real script. Asynchronous, so the stand-ins here can answer it. */
function pipeline(env: Record<string, string> = {}) {
  return new Promise<{ code: number | null; out: string }>((done) => {
    const child = spawn(process.execPath, ["scripts/pipeline-run.mjs", "--schedule"], {
      env: { ...process.env, COUNTY_SERVICE_URL: countyUrl, RESEARCH_CACHE: cache, PIPELINE_RETRY_MS: "10", HEARTBEAT_URL: "", PIPELINE_REPORTS_URL: "", ...env },
    });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    child.on("close", (code) => done({ code, out }));
  });
}

const lastSteps = async () => {
  const run = await service.from("pipeline_runs").select("*, steps:pipeline_steps(*)").order("seq", { ascending: false }).limit(1).single();
  return Object.fromEntries(run.data!.steps.map((step) => [step.stage, step]));
};
const permitId = async (number: string) =>
  (await service.from("permits").select("id").eq("permit_number", `${RUN}-${number}`).single()).data!.id;
const finding = async (number: string) =>
  (await service.from("research_findings").select("*").eq("permit_id", await permitId(number)).single()).data!;

test("a new permit goes from the county service to a customer's report", async ({ page, baseURL }) => {
  test.setTimeout(300_000);

  await test.step("collects, classifies and researches with nobody signed in", async () => {
    const run = await pipeline();
    expect(run.code, run.out).toBe(0);
    const steps = await lastSteps();
    expect(steps.collect.counts).toMatchObject({ received: 6, imported: 4, left_out: 1, duplicate: 1 });
    expect(steps.match).toMatchObject({ outcome: "skipped" });
    expect((await finding("DENTAL")).grade).toBe("A");
    expect((await finding("DENTAL")).business_name).toBe("Lantern Test Dental");
    // Two businesses at one suite is not decided by a guess.
    expect((await finding("TWO")).grade).toBe("C");
    expect((await finding("EMPTY")).grade).toBe("D");
  });

  await test.step("running it again adds and changes nothing", async () => {
    const before = (await finding("DENTAL")).checked_at;
    const run = await pipeline();
    expect(run.code, run.out).toBe(0);
    expect((await lastSteps()).collect.counts).toMatchObject({ received: 6, duplicate: 5, left_out: 1 });
    expect((await finding("DENTAL")).checked_at).toBe(before);
  });

  await test.step("shows what is left for a person", async () => {
    await signIn(page, ui.email);
    await expect(page.getByRole("list", { name: "Tasks" })).toContainText("to call or email");

    // Research fills the form; it confirms and verifies nothing.
    await page.goto(`/admin/research/${await permitId("DENTAL")}`);
    await page.getByRole("button", { name: "Fill empty fields from research" }).click();
    await expect(page.getByLabel("Business name")).toHaveValue("Lantern Test Dental");
    await expect(page.getByLabel("Business phone")).toHaveValue("703-555-0161");
    await expect(page.getByLabel("Phone status")).toHaveValue("not_researched");
    for (const [name, path] of [["research", page.url()], ["overview", "/admin"]]) {
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        // Leaving with the filled, unsaved form asks first.
        page.once("dialog", (dialog) => void dialog.accept());
        await page.goto(path);
        expect(await overflow(page), `${name} at ${width}`).toBeLessThanOrEqual(0);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/m31-${name}-${width}.png`, fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/operations");
    const calls = page.getByRole("table", { name: "Ready for a phone call" });
    await expect(calls.getByText("703-555-0161")).toBeVisible();
    await expect(page.getByRole("table", { name: "Need a decision" }).getByText(`${STREET} Unit: 20`, { exact: false })).toBeVisible();
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await overflow(page), `operations at ${width}`).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/m29-operations-${width}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  const account = await subscribedCompany(`${RUN} Cleaning`, users);
  let lead = "";
  await test.step("the one manual step: a person verifies the contact and approves", async () => {
    lead = await qualifyPermit(api.client, await permitId("DENTAL"), `${RUN} Lantern Test Dental`);
  });

  // Every other company is blocked, so there is nothing to choose between.
  const block = async (companyId: string) =>
    expect((await api.client.rpc("set_company_block", { p_company_id: companyId, p_blocked: true, p_reason: "Pipeline test" })).error).toBeNull();
  const others = await service.from("companies").select("id").neq("id", account.id).is("blocked_at", null);
  for (const other of others.data!) await block(other.id);
  const day = 86_400_000;
  await service
    .from("billing_periods")
    .update({ starts_at: new Date(Date.now() - 20 * day).toISOString(), ends_at: new Date(Date.now() + 10 * day).toISOString() })
    .eq("company_id", account.id);
  ownerSql(
    `insert into public.report_pauses (company_id, reason)
     select id, 'Pipeline test' from public.companies where id <> ${sqlText(account.id)} on conflict do nothing`,
  );
  const why = { p_enabled: true, p_reason: "Pipeline test" };
  expect((await api.client.rpc("set_report_automation", why)).error).toBeNull();

  try {
    await test.step("an admin switches automatic matching on once", async () => {
      await page.goto("/admin/operations");
      await page.getByRole("button", { name: "Turn on automatic matching" }).click();
      const dialog = page.getByRole("alertdialog");
      await dialog.getByLabel("Why?").fill("Pipeline test");
      await dialog.getByRole("button", { name: "Turn on" }).click();
      await expect(page.getByRole("button", { name: "Turn off automatic matching" })).toBeVisible();
    });

    const reportsEnv = { PIPELINE_REPORTS_URL: `${baseURL}/api/cron/reports`, CRON_SECRET: "a scheduler secret used only by tests" };
    await test.step("matches, sends the report, and never sends it twice", async () => {
      const run = await pipeline(reportsEnv);
      expect(run.code, run.out).toBe(0);
      const assigned = await service.from("lead_assignments").select("*").eq("lead_id", lead);
      expect(assigned.data).toHaveLength(1);
      expect(assigned.data![0]).toMatchObject({ company_id: account.id, assigned_by: null, assigned_by_email: "Automatic matching" });
      expect(assigned.data![0].delivered_at).not.toBeNull();
      expect(mail.deliveredTo(account.email)).toHaveLength(1);
      expect((await pipeline(reportsEnv)).code).toBe(0);
      expect(mail.deliveredTo(account.email)).toHaveLength(1);
      expect((await service.from("lead_assignments").select("id").eq("lead_id", lead)).data).toHaveLength(1);
    });

    await test.step("leaves a choice between companies to an admin, and respects a removal", async () => {
      const other = await qualifyPermit(api.client, await permitId("EMPTY"), `${RUN} Second Practice`);
      const rivals: Awaited<ReturnType<typeof subscribedCompany>>[] = [];
      for (const n of [1, 2, 3]) rivals.push(await subscribedCompany(`${RUN} Rival ${n}`, users));
      // Set up like the others, but it has never subscribed.
      const lapsed = await signUpConfirmed({ full_name: "Lee Lapsed", company_name: `${RUN} Lapsed` });
      users.push(lapsed.userId);
      expect((await saveSettings(lapsed.client, { p_specialties: ["office", "medical"] })).error).toBeNull();
      const assignments = async () =>
        (await service.from("lead_assignments").select("id, company_id").eq("lead_id", other)).data!;

      expect((await service.rpc("auto_assign")).error).toBeNull();
      expect(await assignments()).toHaveLength(0);
      const waiting = await api.client.rpc("match_conflicts");
      expect(waiting.data!.find((row) => row.lead_id === other)).toMatchObject({ spots: 3, eligible: 4 });

      await block(rivals[2].id);
      await service.rpc("auto_assign");
      const three = await assignments();
      expect(three.map((a) => a.company_id).sort()).toEqual([account.id, rivals[0].id, rivals[1].id].sort());

      const taken = three.find((a) => a.company_id === rivals[0].id)!;
      expect((await api.client.rpc("remove_assignment", { p_assignment_id: taken.id })).data).toBe("removed");
      await service.rpc("auto_assign");
      expect(await assignments()).toHaveLength(2);
      // One customer sees nothing of another's.
      expect((await rivals[1].client.from("lead_assignments").select("id")).data).toEqual([]);
    });
  } finally {
    await api.client.rpc("set_report_automation", { p_enabled: false, p_reason: "Pipeline test" });
    await api.client.rpc("set_auto_matching", { p_enabled: false, p_reason: "Pipeline test" });
  }

  await test.step("a run that is under way is not doubled", async () => {
    const held = (await service.rpc("pipeline_start", { p_trigger: "manual" })).data as { runId: string };
    const run = await pipeline();
    expect(run.out).toContain("Another run is under way");
    await service.rpc("pipeline_finish", { p_run_id: held.runId });
  });

  await test.step("a county outage is retried, recorded, shown and does not stop the rest", async () => {
    countyStatus = 503;
    const run = await pipeline();
    expect(run.code, run.out).toBe(1);
    const steps = await lastSteps();
    expect(steps.collect).toMatchObject({ outcome: "failed", attempts: 3 });
    expect(steps.research.outcome).toBe("ok");
    await page.goto("/admin/operations");
    await expect(page.getByRole("alert").filter({ hasText: "A stage failed" })).toContainText("503");
    countyStatus = 200;
    expect((await pipeline()).code).toBe(0);
  });
});
