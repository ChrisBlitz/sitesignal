import { randomBytes } from "node:crypto";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../../src/types/database";
import {
  anonClient,
  cleanUp,
  createConfirmedUser,
  loudounAuthority,
  qualifyPermit,
  retirePermits,
  PASSWORD,
  serviceClient,
  saveSettings,
  signUpConfirmed,
  subscribe,
  uniqueEmail,
} from "../helpers/supabase";
import { ownerInsert } from "../helpers/database";

type Table = keyof Database["public"]["Tables"];
type Client = ReturnType<typeof anonClient>;
type Account = { client: Client; userId: string; companyId: string };

const created: string[] = [];
const service = serviceClient();
let alpha: Account;
let beta: Account;
let admin: { client: Client; userId: string };
let loner: { client: Client; userId: string };
let loudounId: string;
let fairfaxId: string;
let permitId: string;
let authorityId: string;
let leadId: string;
let waitingId: string;
const leadPhone = `703-555-0143 ext. ${Date.now() % 100000}`;
let importId: string;
let countyRecordId: string;
let businessId: string;
let candidateId: string;
let identityEventId: string;
let contactId: string;
let contactEventId: string;
let verificationId: string;
let assessmentId: string;
let snapshotId: string;
let runId: string;

const permitRow = (number: string) => ({
  permit_number: number,
  issuing_authority_id: authorityId,
  address: "1 Test Way",
  city: "Testville",
  county_id: loudounId,
  project_type: "tenant_improvement",
  issue_date: "2026-01-05",
  description: "Automated test record.",
  source_url: "https://records.test.example/1",
});
const RUN = `RLS-${Date.now()}`;

async function company(name: string): Promise<Account> {
  const account = await signUpConfirmed({ full_name: `${name} Owner`, company_name: name });
  created.push(account.userId);
  const membership = await service
    .from("company_memberships")
    .select("company_id")
    .eq("user_id", account.userId)
    .single();
  const companyId = membership.data!.company_id;
  return { client: account.client, userId: account.userId, companyId };
}

const sendId = crypto.randomUUID();
const jobRunId = crypto.randomUUID();
const eventId = `event-${sendId}`;
const periodId = crypto.randomUUID();
const refundId = crypto.randomUUID();

beforeAll(async () => {
  const counties = await service.from("counties").select("id, name");
  loudounId = counties.data!.find((c) => c.name === "Loudoun")!.id;
  fairfaxId = counties.data!.find((c) => c.name === "Fairfax")!.id;

  authorityId = (await loudounAuthority()).id;

  const permit = await service.from("permits").insert(permitRow(RUN)).select("id").single();
  permitId = permit.data!.id;
  // Gives the history table one row to protect.
  await service.from("permits").update({ applicant: "First applicant" }).eq("id", permitId);

  alpha = await company("Alpha RLS");
  beta = await company("Beta RLS");

  loner = await signUpConfirmed({ full_name: "No Company" });
  created.push(loner.userId);

  const email = uniqueEmail("admin");
  const adminId = await createConfirmedUser(email);
  created.push(adminId);
  await service.from("platform_admins").insert({ user_id: adminId });
  const client = anonClient();
  const signedIn = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signedIn.error) throw signedIn.error;
  admin = { client, userId: adminId };

  const imported = await client.rpc("import_permits", {
    p_rows: [{ row: 2, ...permitRow(`${RUN}-seed-import`) }],
    p_commit: true,
    p_file_name: `${RUN}.csv`,
  });
  if (imported.error) throw imported.error;
  const record = await service.from("permit_imports").select("id").eq("file_name", `${RUN}.csv`).single();
  importId = record.data!.id;
  // A county row for a permit already held is compared and kept.
  const county = await admin.client.rpc("import_county_permits", {
    p_rows: [{ row: 2, permit_number: RUN, kind: "left_out", record: { Address: "Planted" }, compare: {} }],
    p_commit: true,
    p_file_name: `${RUN}.xlsx`,
    p_file_sha256: createHash("sha256").update(RUN).digest("hex"),
    p_authority_id: authorityId,
    p_source_url: "https://records.test.example/county",
  });
  if (county.error) throw county.error;
  const kept = await service.from("county_permit_records").select("id").eq("permit_id", permitId).single();
  if (kept.error) throw kept.error;
  countyRecordId = kept.data.id;

  const research = await client.rpc("save_research", {
    p_permit_id: permitId,
    p_version: null as never,
    p_values: {
      businessName: `${RUN} Dental`,
      businessType: "dental_office",
      contacts: { phone: { value: leadPhone, state: "not_researched", confirmation: "keep" } },
    },
  });
  if (research.error) throw research.error;
  leadId = (research.data as { leadId: string }).leadId;

  // One business, candidate, evidence item and event to protect.
  const added = await client.rpc("add_business_candidate", {
    p_permit_id: permitId,
    p_business_id: null as never,
    p_values: { name: `${RUN} Identity`, role: "unknown" },
  });
  if (added.error) throw added.error;
  candidateId = (added.data as { candidateId: string }).candidateId;
  const evidence = await client.rpc("add_identity_evidence", {
    p_candidate_id: candidateId,
    p_values: { kind: "phone_call", statement: "Automated test.", observedOn: "2026-01-05" },
  });
  if (evidence.data !== "saved") throw new Error("Could not add the test evidence");
  const candidate = await service.from("business_candidates").select("business_id").eq("id", candidateId).single();
  businessId = candidate.data!.business_id;
  const event = await service.from("identity_events").select("id").eq("candidate_id", candidateId).eq("kind", "evidence_added").single();
  identityEventId = String(event.data!.id);

  // One contact with its source, research note and event to protect.
  const confirmed = await client.rpc("decide_business_candidate", {
    p_candidate_id: candidateId,
    p_version: (await service.from("business_candidates").select("updated_at").eq("id", candidateId).single()).data!
      .updated_at,
    p_status: "confirmed",
    p_role: "owner",
    p_note: "",
  });
  if (confirmed.data !== "saved") throw new Error("Could not confirm the test business");
  const contact = await client.rpc("add_business_contact", {
    p_permit_id: permitId,
    p_business_id: businessId,
    p_values: { kind: "phone", value: "703-555-0188", sourceKind: "phone_call", observedOn: "2026-01-05" },
  });
  if (contact.error) throw contact.error;
  contactId = (contact.data as { contactId: string }).contactId;
  const contactEvent = await service.from("contact_events").select("id").eq("contact_id", contactId).single();
  contactEventId = String(contactEvent.data!.id);

  const checked = await client.rpc("record_verification", {
    p_permit_id: permitId,
    p_values: { dimension: "business", outcome: "unable", method: "phone_conversation", observedOn: "2026-01-05" },
  });
  if (checked.data !== "saved") throw new Error("Could not record the test verification");
  const assessed = await client.rpc("assess_value", {
    p_permit_id: permitId,
    p_values: { tags: ["uncertain"], rationale: "Test record.", source: "researcher" },
  });
  if (assessed.data !== "saved") throw new Error("Could not record the test assessment");
  // One source, listing, run and finding to protect. Only this file loads "nppes".
  const loaded = await client.rpc("load_source_snapshot", {
    p_provider: "nppes", p_release: "test", p_license: "test", p_raw_count: 1, p_force: true,
    p_checksum: createHash("sha256").update(`${RUN}-source`).digest("hex"),
    p_rows: [{ recordId: RUN, origin: "nppes", license: "test", name: "Planted Listing", street: "1 Test Way", served: "unknown" }],
  });
  if (loaded.error) throw loaded.error;
  snapshotId = (await service.from("source_listings").select("snapshot_id").eq("record_id", RUN).single()).data!.snapshot_id;
  const researched = await client.rpc("save_research_findings", {
    p_rules: "test", p_counts: {}, p_errors: [],
    p_findings: [{ permitId, inputHash: RUN, grade: "D" }],
  });
  if (researched.error) throw researched.error;
  runId = (researched.data as { runId: string }).runId;

  verificationId = (await service.from("verification_records").select("id").eq("permit_id", permitId).single()).data!.id;
  assessmentId = (await service.from("value_assessments").select("id").eq("permit_id", permitId).single()).data!.id;

  // One Early Watch permit, so that table and the history each hold a row.
  const waiting = await service.from("permits").insert(permitRow(`${RUN}-waiting`)).select("id").single();
  waitingId = waiting.data!.id;
  const aside = await client.rpc("set_research_aside", {
    p_permit_id: waitingId,
    p_version: (await service.from("permits").select("updated_at").eq("id", waitingId).single()).data!.updated_at,
    p_status: "early_watch",
    p_values: { waitingReason: "Tenant not named yet", recheckOn: "2099-01-01" },
  });
  if (aside.error) throw aside.error;

  // One waitlist row and one history row of Beta's to protect.
  await saveSettings(beta.client, { p_waitlist: [fairfaxId] });
  const blocked = await admin.client.rpc("set_company_block", {
    p_company_id: beta.companyId,
    p_blocked: true,
    p_reason: "Test block",
  });
  if (blocked.data !== "saved") throw new Error("Could not block the test company");

  // One subscription, assignment and history row of Beta's, past the rules.
  await subscribe(beta.companyId);
  for (const [table, row] of [
    ["lead_assignments", { lead_id: leadId, company_id: beta.companyId, assigned_by: adminId }],
    ["assignment_events", { lead_id: leadId, company_id: beta.companyId, kind: "assigned" }],
    // Records about an assignment; no assignment is needed to protect them.
    ["reports", { company_id: beta.companyId, intro: "Beta's" }],
    [
      "report_sends",
      {
        id: sendId, company_id: beta.companyId, period_starts_on: "2026-01-01",
        period_next_starts_on: "2026-02-01", number: 1, lead_count: 1, status: "failed",
        recipient_email: "beta@test.example", subject: "Beta's", html: "x", body_text: "x",
      },
    ],
    ["stripe_events", { event_id: eventId, type: "invoice.paid" }],
    ["billing_flags", { company_id: beta.companyId, kind: "dispute", ref: sendId }],
    [
      "billing_periods",
      {
        id: periodId,
        company_id: beta.companyId,
        starts_at: "2020-01-01T00:00:00Z",
        ends_at: "2020-02-01T00:00:00Z",
        plan_cents: 15000,
        status: "paid",
      },
    ],
    [
      "guarantee_refunds",
      {
        id: refundId,
        billing_period_id: periodId,
        company_id: beta.companyId,
        leads_delivered: 0,
        amount_cents: 15000,
        status: "approved",
      },
    ],
    ["lead_concern_events", { lead_id: leadId, kind: "county_changed", signature: RUN, action: "reviewed" }],
    ["report_pauses", { company_id: beta.companyId, reason: "Beta's" }],
    ["report_automation_events", { kind: "paused", company_id: beta.companyId, reason: "Beta's" }],
    // Finished, so it never makes a test's job run look like a second one.
    [
      "report_job_runs",
      { id: jobRunId, enabled: false, finished_at: "2026-01-01T00:00:00Z" },
    ],
    ["report_job_results", { run_id: jobRunId, company_id: beta.companyId, outcome: "sent" }],
    // Finished, so it never looks like a pipeline run that is under way.
    ["pipeline_runs", { id: jobRunId, trigger: "manual", finished_at: "2026-01-01T00:00:00Z" }],
    ["pipeline_steps", { run_id: jobRunId, stage: "collect", outcome: "skipped" }],
    ["pipeline_setting_events", { auto_matching: false, reason: "Seeded" }],
    ["report_send_items", { send_id: sendId, assignment_id: beta.companyId, lead_id: leadId, lead: {} }],
    ["email_events", { event_id: eventId, message_id: eventId, kind: "bounced", at: "2026-01-01T00:00:00Z" }],
    ["lead_status_events", { assignment_id: beta.companyId, company_id: beta.companyId, status: "won" }],
    ["lead_notes", { assignment_id: beta.companyId, company_id: beta.companyId, body: "Private" }],
    ["lead_disputes", { assignment_id: beta.companyId, company_id: beta.companyId, lead_id: leadId, reason: "Wrong" }],
    ["contact_suppressions", { kind: "email", value_hash: randomBytes(32).toString("hex"), reason: "Seeded" }],
  ] as const) {
    const added = ownerInsert(table, row);
    if (added.error) throw new Error(added.error.message);
  }
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(created);
});

/**
 * One entry per table: the column that says who a row belongs to, a row an
 * attacker might try to add to Beta, and a change they might try to make.
 * The type makes a new table a compile error until it is covered here.
 */
const TABLES: Record<
  Table,
  {
    ownerColumn: string;
    owner: () => string;
    insert: () => Record<string, unknown>;
    update: Record<string, unknown>;
  }
> = {
  contact_suppressions: {
    ownerColumn: "reason",
    owner: () => "Seeded",
    insert: () => ({ kind: "phone", value_hash: randomBytes(32).toString("hex") }),
    update: { reason: "Hijacked" },
  },
  pipeline_runs: {
    ownerColumn: "id",
    owner: () => jobRunId,
    insert: () => ({ trigger: "manual" }),
    update: { trigger: "schedule" },
  },
  pipeline_steps: {
    ownerColumn: "run_id",
    owner: () => jobRunId,
    insert: () => ({ run_id: jobRunId, stage: "match", outcome: "ok" }),
    update: { detail: "Hijacked" },
  },
  pipeline_settings: {
    ownerColumn: "one",
    owner: () => "true",
    insert: () => ({ one: true }),
    update: { auto_matching: true },
  },
  pipeline_setting_events: {
    ownerColumn: "reason",
    owner: () => "Seeded",
    insert: () => ({ auto_matching: true, reason: "Planted" }),
    update: { reason: "Hijacked" },
  },
  report_automation: {
    ownerColumn: "one",
    owner: () => "true",
    insert: () => ({ one: true }),
    update: { enabled: true },
  },
  report_pauses: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ company_id: alpha.companyId, reason: "Planted" }),
    update: { reason: "Hijacked" },
  },
  report_automation_events: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ kind: "resumed", company_id: beta.companyId }),
    update: { reason: "Hijacked" },
  },
  report_job_runs: {
    ownerColumn: "id",
    owner: () => jobRunId,
    insert: () => ({ enabled: true }),
    update: { enabled: true },
  },
  report_job_results: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ run_id: jobRunId, company_id: beta.companyId, outcome: "sent" }),
    update: { detail: "Hijacked" },
  },
  users: {
    ownerColumn: "id",
    owner: () => beta.userId,
    insert: () => ({ id: beta.userId, email: "x@test.example" }),
    update: { name: "Hijacked" },
  },
  companies: {
    ownerColumn: "id",
    owner: () => beta.companyId,
    insert: () => ({ name: "Planted" }),
    update: { name: "Hijacked" },
  },
  company_memberships: {
    ownerColumn: "user_id",
    owner: () => beta.userId,
    insert: () => ({ company_id: beta.companyId, user_id: loner.userId }),
    update: { role: "member" },
  },
  platform_admins: {
    ownerColumn: "user_id",
    owner: () => admin.userId,
    insert: () => ({ user_id: loner.userId }),
    update: { created_at: "2000-01-01T00:00:00Z" },
  },
  permits: {
    ownerColumn: "id",
    owner: () => permitId,
    insert: () => permitRow(`${RUN}-planted`),
    update: { research_status: "qualified" },
  },
  permit_edits: {
    ownerColumn: "permit_id",
    owner: () => permitId,
    insert: () => ({ permit_id: permitId, changes: {} }),
    update: { changes: {} },
  },
  permit_authorities: {
    ownerColumn: "id",
    owner: () => authorityId,
    insert: () => ({ name: "Planted", county_id: loudounId, source_url: "https://x.test.example" }),
    update: { active: false },
  },
  permit_authority_aliases: {
    ownerColumn: "alias",
    owner: () => "loudoun county",
    insert: () => ({ alias: "planted spelling", authority_id: authorityId }),
    update: { alias: "hijacked" },
  },
  permit_imports: {
    ownerColumn: "id",
    owner: () => importId,
    insert: () => ({ imported_count: 0, duplicate_count: 0, failed_count: 0, invalid_count: 0 }),
    update: { imported_count: 999 },
  },
  county_permit_records: {
    ownerColumn: "id",
    owner: () => countyRecordId,
    insert: () => ({ permit_id: permitId, import_id: importId, file_name: "x", sheet_row: 2, record: {} }),
    update: { reviewed_at: "2026-01-01T00:00:00Z" },
  },
  leads: {
    ownerColumn: "id",
    owner: () => leadId,
    insert: () => ({ main_permit_id: permitId }),
    update: { business_name: "Hijacked" },
  },
  lead_permits: {
    ownerColumn: "lead_id",
    owner: () => leadId,
    insert: () => ({ lead_id: leadId, permit_id: permitId }),
    update: { added_at: "2000-01-01T00:00:00Z" },
  },
  lead_concern_events: {
    ownerColumn: "lead_id",
    owner: () => leadId,
    insert: () => ({ lead_id: leadId, kind: "county_changed", signature: "planted", action: "reviewed" }),
    update: { note: "Hijacked" },
  },
  lead_contacts: {
    // A lead has a phone row and an email row, so pick one by its value.
    ownerColumn: "value",
    owner: () => leadPhone,
    insert: () => ({ lead_id: leadId, type: "email" }),
    update: { value: "hijacked@test.example" },
  },
  early_watch: {
    ownerColumn: "permit_id",
    owner: () => waitingId,
    insert: () => ({ permit_id: permitId, waiting_reason: "Planted", recheck_on: "2099-01-01" }),
    update: { waiting_reason: "Hijacked" },
  },
  lead_events: {
    ownerColumn: "actor_id",
    owner: () => admin.userId,
    insert: () => ({ permit_ids: [permitId], kind: "qualified" }),
    update: { reason: "Hijacked" },
  },
  counties: {
    ownerColumn: "id",
    owner: () => fairfaxId,
    insert: () => ({ name: "Planted", state: "VA", is_live: true }),
    update: { is_live: true },
  },
  company_counties: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ company_id: beta.companyId, county_id: fairfaxId }),
    update: { county_id: "00000000-0000-0000-0000-000000000000" },
  },
  company_waitlist: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ company_id: beta.companyId, county_id: loudounId }),
    update: { county_id: "00000000-0000-0000-0000-000000000000" },
  },
  company_status_events: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({
      company_id: beta.companyId,
      blocked: false,
      reason: "Planted",
      actor_id: admin.userId,
      actor_email: "x@test.example",
    }),
    update: { reason: "Hijacked" },
  },
  company_subscriptions: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ company_id: alpha.companyId, status: "active", anchor_date: "2026-01-01" }),
    update: { status: "canceled", paid_through: "2099-01-01T00:00:00Z" },
  },
  lead_assignments: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ lead_id: leadId, company_id: alpha.companyId, assigned_by: admin.userId }),
    update: { assigned_by_email: "hijacked@test.example" },
  },
  assignment_events: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ lead_id: leadId, company_id: beta.companyId, kind: "assigned" }),
    update: { actor_email: "hijacked@test.example" },
  },
  lead_status_events: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ assignment_id: beta.companyId, company_id: beta.companyId, status: "won" }),
    update: { status: "lost" },
  },
  lead_notes: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ assignment_id: beta.companyId, company_id: beta.companyId, body: "Planted" }),
    update: { body: "Hijacked" },
  },
  lead_disputes: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ assignment_id: leadId, company_id: beta.companyId, lead_id: leadId, reason: "No" }),
    update: { outcome: "confirmed" },
  },
  reports: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ company_id: alpha.companyId, intro: "Planted" }),
    update: { intro: "Hijacked" },
  },
  report_sends: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ company_id: alpha.companyId }),
    update: { status: "sent" },
  },
  report_send_items: {
    ownerColumn: "send_id",
    owner: () => sendId,
    insert: () => ({ send_id: sendId, assignment_id: leadId, lead_id: leadId, lead: {} }),
    update: { lead: { businessName: "Hijacked" } },
  },
  email_events: {
    ownerColumn: "event_id",
    owner: () => eventId,
    insert: () => ({ event_id: "planted", message_id: "m", kind: "delivered", at: "2026-01-01T00:00:00Z" }),
    update: { kind: "delivered" },
  },
  billing_periods: {
    ownerColumn: "id",
    owner: () => periodId,
    insert: () => ({
      company_id: alpha.companyId,
      starts_at: "2026-01-01T00:00:00Z",
      ends_at: "2099-01-01T00:00:00Z",
      plan_cents: 15000,
      status: "paid",
    }),
    update: { charged_cents: 0 },
  },
  guarantee_refunds: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({
      billing_period_id: periodId,
      company_id: alpha.companyId,
      leads_delivered: 0,
      amount_cents: 15000,
      status: "approved",
    }),
    update: { status: "succeeded" },
  },
  guarantee_refund_events: {
    ownerColumn: "refund_id",
    owner: () => refundId,
    insert: () => ({ refund_id: refundId, status: "succeeded", attempt: 1 }),
    update: { status: "succeeded" },
  },
  billing_flags: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ company_id: alpha.companyId, kind: "dispute", ref: "planted" }),
    update: { detail: "Hijacked" },
  },
  stripe_events: {
    ownerColumn: "event_id",
    owner: () => eventId,
    insert: () => ({ event_id: "planted-stripe", type: "invoice.paid" }),
    update: { type: "invoice.voided" },
  },
  businesses: {
    ownerColumn: "id",
    owner: () => businessId,
    insert: () => ({ name: "Planted" }),
    update: { name: "Hijacked" },
  },
  business_candidates: {
    ownerColumn: "id",
    owner: () => candidateId,
    insert: () => ({ permit_id: waitingId, business_id: businessId }),
    update: { status: "confirmed" },
  },
  candidate_evidence: {
    ownerColumn: "candidate_id",
    owner: () => candidateId,
    insert: () => ({ candidate_id: candidateId, kind: "phone_call", statement: "Planted", checked_address: "x", observed_on: "2026-01-05" }),
    update: { statement: "Hijacked" },
  },
  identity_events: {
    ownerColumn: "id",
    owner: () => identityEventId,
    insert: () => ({ kind: "confirmed" }),
    update: { note: "Hijacked" },
  },
  business_contacts: {
    ownerColumn: "id",
    owner: () => contactId,
    insert: () => ({ business_id: businessId, kind: "phone", value: "703-555-0100" }),
    update: { value: "703-555-0199" },
  },
  contact_sources: {
    ownerColumn: "contact_id",
    owner: () => contactId,
    insert: () => ({ contact_id: contactId, kind: "phone_call", permit_id: permitId, checked_address: "x", observed_on: "2026-01-05" }),
    update: { names_location: true },
  },
  contact_research: {
    ownerColumn: "business_id",
    owner: () => businessId,
    insert: () => ({ business_id: businessId, status: "to_research" }),
    update: { status: "nothing_found" },
  },
  contact_events: {
    ownerColumn: "id",
    owner: () => contactEventId,
    insert: () => ({ business_id: businessId, kind: "added" }),
    update: { detail: "Hijacked" },
  },
  verification_records: {
    ownerColumn: "id",
    owner: () => verificationId,
    insert: () => ({
      permit_id: permitId, dimension: "business", outcome: "confirmed", method: "phone_conversation",
      spoke_with: "front_desk", name_seen: "Forged", checked_address: "x", observed_on: "2026-01-05",
    }),
    update: { outcome: "confirmed" },
  },
  value_assessments: {
    ownerColumn: "id",
    owner: () => assessmentId,
    insert: () => ({ permit_id: permitId, tags: ["commercial"], rationale: "Forged", source: "researcher" }),
    update: { rationale: "Hijacked" },
  },
  source_snapshots: {
    ownerColumn: "id",
    owner: () => snapshotId,
    insert: () => ({ provider: "nppes", release: "x", license: "x", checksum: "0".repeat(64), raw_count: 0, record_count: 0 }),
    update: { release: "Hijacked" },
  },
  source_listings: {
    ownerColumn: "snapshot_id",
    owner: () => snapshotId,
    insert: () => ({ snapshot_id: snapshotId, provider: "nppes", record_id: "x", origin: "x", license: "x", name: "Planted", street: "1 A St", served: "unknown" }),
    update: { name: "Hijacked" },
  },
  research_runs: {
    ownerColumn: "id",
    owner: () => runId,
    insert: () => ({ rules_version: "x" }),
    update: { rules_version: "Hijacked" },
  },
  research_findings: {
    ownerColumn: "permit_id",
    owner: () => permitId,
    insert: () => ({ permit_id: waitingId, run_id: runId, rules_version: "x", input_hash: "x", grade: "A" }),
    update: { grade: "A" },
  },
  company_specialties: {
    ownerColumn: "company_id",
    owner: () => beta.companyId,
    insert: () => ({ company_id: beta.companyId, specialty: "medical" }),
    update: { specialty: "medical" },
  },
};

/** The rows as the database really holds them, past all policies. */
async function truth(table: Table) {
  const { ownerColumn, owner } = TABLES[table];
  const { data, error } = await service.from(table).select("*").eq(ownerColumn, owner());
  if (error) throw error;
  return data;
}

// The county list is shared reference data, not anyone's private row.
const SHARED: Table[] = ["counties"];

describe.each([
  ["another company's user", () => alpha.client],
  ["a user with no company", () => loner.client],
  ["a signed-out visitor", () => anonClient()],
])("%s", (actor, client) => {
  describe.each(Object.keys(TABLES) as Table[])("on %s", (table) => {
    const { ownerColumn, owner, insert, update } = TABLES[table];
    // The loose type lets one test body drive every table.
    const from = () => client().from(table) as unknown as ReturnType<Client["from"]>;

    it("cannot read the row", async () => {
      const { data } = await client().from(table).select("*").eq(ownerColumn, owner());
      const signedIn = actor !== "a signed-out visitor";
      if (SHARED.includes(table) && signedIn) expect(data).toHaveLength(1);
      else expect(data ?? []).toEqual([]);
    });

    it("cannot add a row", async () => {
      const { error } = await from().insert(insert() as never);
      expect(error?.code).toBe("42501");
    });

    it("cannot change the row", async () => {
      const before = await truth(table);
      expect(before).toHaveLength(1);
      await from()
        .update(update as never)
        .eq(ownerColumn, owner());
      expect(await truth(table)).toEqual(before);
    });

    it("cannot delete the row", async () => {
      const { error } = await from().delete().eq(ownerColumn, owner());
      expect(error?.code).toBe("42501");
      expect(await truth(table)).toHaveLength(1);
    });
  });
});

describe("a customer on their own account", () => {
  it("reads their company, areas and specialties", async () => {
    const [companies, areas, specialties] = await Promise.all([
      alpha.client.from("companies").select("id"),
      alpha.client.from("company_counties").select("company_id"),
      alpha.client.from("company_specialties").select("company_id"),
    ]);
    expect(companies.data).toEqual([{ id: alpha.companyId }]);
    expect(areas.data).toEqual([{ company_id: alpha.companyId }]);
    expect(specialties.data).toEqual([{ company_id: alpha.companyId }]);
  });

  it("can edit their company profile and their own preferences", async () => {
    const saved = await saveSettings(alpha.client, {
      p_name: "Alpha Renamed",
      p_website: "https://alpha.test.example",
      p_phone: "703-555-0100",
    });
    expect(saved.data).toBe("saved");
    const profile = await alpha.client.from("companies").select("name, website").single();
    expect(profile.data).toEqual({ name: "Alpha Renamed", website: "https://alpha.test.example" });

    const prefs = await alpha.client
      .from("users")
      .update({ report_emails: false })
      .eq("id", alpha.userId)
      .select("report_emails");
    expect(prefs.data).toEqual([{ report_emails: false }]);
  });

  it.each([
    ["name, past the settings function", { name: "Direct" }],
    ["block", { blocked_at: null }],
    ["onboarding date", { onboarded_at: null }],
    ["Stripe customer id", { stripe_customer_id: "cus_forged" }],
    ["id", { id: "00000000-0000-0000-0000-000000000000" }],
    ["created date", { created_at: "2000-01-01T00:00:00Z" }],
  ])("cannot change their %s", async (_label, change) => {
    const { error } = await alpha.client.from("companies").update(change).eq("id", alpha.companyId);
    expect(error?.code).toBe("42501");
  });

  it("cannot change their email outside the auth service", async () => {
    const { error } = await alpha.client
      .from("users")
      .update({ email: "other@test.example" })
      .eq("id", alpha.userId);
    expect(error?.code).toBe("42501");
  });

  it("cannot remove their own service areas or specialties directly", async () => {
    const area = await alpha.client.from("company_counties").delete().eq("company_id", alpha.companyId);
    expect(area.error?.code).toBe("42501");
    const specialty = await alpha.client
      .from("company_specialties")
      .delete()
      .eq("company_id", alpha.companyId);
    expect(specialty.error?.code).toBe("42501");
  });

  it("is rejected by the database for an over-long value", async () => {
    const { error } = await saveSettings(alpha.client, { p_website: "x".repeat(201) });
    expect(error?.code).toBe("23514");
  });
});

describe("an admin", () => {
  it("reads every company and its settings", async () => {
    const ids = [alpha.companyId, beta.companyId];
    const companies = await admin.client.from("companies").select("id").in("id", ids);
    expect(companies.data).toHaveLength(2);
    const areas = await admin.client.from("company_counties").select("company_id").in("company_id", ids);
    expect(areas.data).toHaveLength(2);
    const users = await admin.client.from("users").select("id").in("id", [alpha.userId, beta.userId]);
    expect(users.data).toHaveLength(2);
  });

  it("cannot write customer data through a browser session", async () => {
    await admin.client.from("companies").update({ name: "Edited" }).eq("id", beta.companyId);
    const after = await service.from("companies").select("name").eq("id", beta.companyId).single();
    expect(after.data?.name).toBe("Beta RLS");

    const promote = await admin.client.from("platform_admins").insert({ user_id: loner.userId });
    expect(promote.error?.code).toBe("42501");
  });

  it("stops seeing other companies as soon as admin rights are removed", async () => {
    await service.from("platform_admins").delete().eq("user_id", admin.userId);
    const companies = await admin.client.from("companies").select("id");
    expect(companies.data).toEqual([]);
    await service.from("platform_admins").insert({ user_id: admin.userId });
  });
});

describe("permits", () => {
  it("can be added and read by an admin, who is recorded as the author", async () => {
    const { data, error } = await admin.client
      .from("permits")
      .insert(permitRow(`${RUN}-A`))
      .select("created_by, research_status")
      .single();
    expect(error).toBeNull();
    expect(data).toEqual({ created_by: admin.userId, research_status: "new" });
  });

  it("can't be given a status, author or date by an admin session", async () => {
    for (const forged of [
      { research_status: "qualified" },
      { created_by: alpha.userId },
      { created_at: "2000-01-01T00:00:00Z" },
    ]) {
      const { error } = await admin.client
        .from("permits")
        .insert({ ...permitRow(`${RUN}-F`), ...forged });
      expect(error?.code).toBe("42501");
    }
  });

  it("can't be added twice, whatever the capitals or spaces", async () => {
    const { error } = await admin.client.from("permits").insert(permitRow(`  ${RUN.toLowerCase()} `));
    expect(error?.code).toBe("23505");
  });

  it("allows the same number from a different authority", async () => {
    const other = await service
      .from("permit_authorities")
      .insert({ name: `${RUN} authority`, county_id: loudounId, source_url: "https://x.test.example" })
      .select("id")
      .single();
    const { error } = await admin.client
      .from("permits")
      .insert({ ...permitRow(RUN), issuing_authority_id: other.data!.id });
    expect(error).toBeNull();
    await service.from("permit_authorities").update({ active: false }).eq("id", other.data!.id);
  });

  it.each([
    ["a script link", { source_url: "javascript:alert(1)" }],
    ["an unknown project type", { project_type: "demolition" }],
    ["a blank description", { description: "   " }],
  ])("are refused by the database with %s", async (_label, bad) => {
    const { error } = await admin.client
      .from("permits")
      .insert({ ...permitRow(`${RUN}-B`), ...bad });
    expect(error?.code).toBe("23514");
  });
});

describe("editing permits", () => {
  let next = 0;
  async function newPermit() {
    const row = permitRow(`${RUN}-edit-${next++}`);
    const { data, error } = await admin.client.from("permits").insert(row).select("id").single();
    if (error) throw error;
    return { id: data.id, row };
  }
  const history = async (id: string) =>
    (await admin.client.from("permit_edits").select("*").eq("permit_id", id).order("id")).data!;
  const stored = async (id: string) =>
    (await service.from("permits").select("*").eq("id", id).single()).data!;

  it("records who, when and what, and keeps every earlier entry", async () => {
    const { id } = await newPermit();
    await admin.client.from("permits").update({ city: "Ashburn" }).eq("id", id);
    await admin.client
      .from("permits")
      .update({ city: "Leesburg", project_type: "change_of_use" })
      .eq("id", id);

    const entries = await history(id);
    expect(entries.map((entry) => entry.changes)).toEqual([
      { city: { from: "Testville", to: "Ashburn" } },
      {
        city: { from: "Ashburn", to: "Leesburg" },
        project_type: { from: "tenant_improvement", to: "change_of_use" },
      },
    ]);
    expect(entries[0].edited_by).toBe(admin.userId);
    expect(entries[0].editor_email).toMatch(/^admin-.*@test\.example$/);
    expect(Date.parse(entries[0].edited_at)).not.toBeNaN();
  });

  it("records nothing when nothing changed", async () => {
    const { id, row } = await newPermit();
    await admin.client.from("permits").update({ city: row.city }).eq("id", id);
    expect(await history(id)).toEqual([]);
  });

  it("does not let an admin rewrite or erase history", async () => {
    const { id } = await newPermit();
    await admin.client.from("permits").update({ city: "Ashburn" }).eq("id", id);
    const before = await history(id);

    const changed = await admin.client.from("permit_edits").update({ changes: {} }).eq("permit_id", id);
    const erased = await admin.client.from("permit_edits").delete().eq("permit_id", id);
    const forged = await admin.client.from("permit_edits").insert({ permit_id: id, changes: {} });
    expect([changed, erased, forged].map((result) => result.error?.code)).toEqual([
      "42501",
      "42501",
      "42501",
    ]);
    expect(await history(id)).toEqual(before);
  });

  it.each(["in_research", "qualified", "early_watch", "not_relevant"])(
    "is refused once a permit is %s",
    async (research_status) => {
      const { id } = await newPermit();
      if (research_status === "qualified") await qualifyPermit(admin.client, id);
      else await service.from("permits").update({ research_status }).eq("id", id);
      const before = await stored(id);

      const { data } = await admin.client
        .from("permits")
        .update({ city: "Elsewhere" })
        .eq("id", id)
        .select("id");
      expect(data).toEqual([]);
      expect(await stored(id)).toEqual(before);
      expect(await history(id)).toEqual([]);
    },
  );

  it("cannot change status, author or dates", async () => {
    const { id } = await newPermit();
    for (const forged of [
      { research_status: "qualified" },
      { created_by: alpha.userId },
      { created_at: "2000-01-01T00:00:00Z" },
    ]) {
      const { error } = await admin.client.from("permits").update(forged).eq("id", id);
      expect(error?.code).toBe("42501");
    }
  });

  it("applies the same database rules as adding", async () => {
    const { id } = await newPermit();
    const { row } = await newPermit();
    const update = (change: { permit_number?: string; issue_date?: string; source_url?: string }) =>
      admin.client.from("permits").update(change).eq("id", id);

    expect((await update({ permit_number: row.permit_number.toLowerCase() })).error?.code).toBe("23505");
    expect((await update({ issue_date: "2999-01-01" })).error?.code).toBe("23514");
    expect((await update({ source_url: "javascript:alert(1)" })).error?.code).toBe("23514");
    expect(await history(id)).toEqual([]);
  });

  it("refuses a future date when adding too", async () => {
    const { error } = await admin.client
      .from("permits")
      .insert({ ...permitRow(`${RUN}-future`), issue_date: "2999-01-01" });
    expect(error?.code).toBe("23514");
  });
});

describe("importing permits", () => {
  const rows = (...items: Record<string, unknown>[]) =>
    items.map((item, index) => ({ row: index + 2, ...item }));
  const saved = async (prefix: string) =>
    (await service.from("permits").select("permit_number").like("permit_number", `${prefix}%`)).data!;

  it.each([
    ["a customer", () => alpha.client],
    ["a user with no company", () => loner.client],
    ["a signed-out visitor", () => anonClient()],
  ])("is refused for %s", async (_label, client) => {
    const { error } = await client().rpc("import_permits", {
      p_rows: rows(permitRow(`${RUN}-intruder`)),
      p_commit: true,
    });
    expect(error?.code).toBe("42501");
    expect(await saved(`${RUN}-intruder`)).toEqual([]);
  });

  it("previews without saving anything", async () => {
    const { data } = await admin.client.rpc("import_permits", {
      p_rows: rows(permitRow(`${RUN}-preview`), permitRow(RUN)),
      p_commit: false,
    });
    expect(data).toEqual([
      { row_number: 2, outcome: "ready" },
      { row_number: 3, outcome: "duplicate" },
    ]);
    expect(await saved(`${RUN}-preview`)).toEqual([]);
  });

  it("reports each row, and a refused row doesn't undo or hide the others", async () => {
    const { data, error } = await admin.client.rpc("import_permits", {
      p_rows: rows(
        permitRow(`${RUN}-imp-1`),
        { ...permitRow(`${RUN}-imp-2`), issue_date: "2999-01-01" },
        permitRow(RUN),
        permitRow(`${RUN}-imp-1`),
        permitRow(`${RUN}-imp-3`),
      ),
      p_commit: true,
    });
    expect(error).toBeNull();
    expect(data!.map((row) => row.outcome)).toEqual([
      "imported",
      "failed",
      "duplicate",
      "duplicate",
      "imported",
    ]);
    expect((await saved(`${RUN}-imp`)).map((p) => p.permit_number).sort()).toEqual([
      `${RUN}-imp-1`,
      `${RUN}-imp-3`,
    ]);
  });

  it("refuses more than 500 rows and saves none", async () => {
    const { error } = await admin.client.rpc("import_permits", {
      p_rows: rows(...Array.from({ length: 501 }, (_, i) => permitRow(`${RUN}-many-${i}`))),
      p_commit: true,
    });
    expect(error?.code).toBe("23514");
    expect(await saved(`${RUN}-many`)).toEqual([]);
  });
});

describe("helpers", () => {
  it("are not callable through the API", async () => {
    const { error } = await alpha.client.rpc("is_admin" as never);
    expect(error).not.toBeNull();
  });
});
