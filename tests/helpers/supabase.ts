import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { billingPeriod, periodContaining } from "../../src/lib/billing/periods";
import type { Database } from "../../src/types/database";
import { ownerSql, sqlText } from "./database";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const secretKey = process.env.SUPABASE_SECRET_KEY ?? "";

// These tests create and delete users, so they only ever run against a local database.
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
  throw new Error("Integration tests need the local Supabase URL in .env.local");
}

// What they write includes history nothing can delete, so never to a database anyone keeps.
if (process.env.TEST_DATABASE_DISPOSABLE !== "1") {
  throw new Error("Run these with `pnpm test:isolated`: they leave permanent records behind");
}

const options = { auth: { persistSession: false, autoRefreshToken: false } };

export const PASSWORD = "test-password-123";
export const serviceClient = () => createClient<Database>(url, secretKey, options);
export const anonClient = () => createClient<Database>(url, publishableKey, options);

export const uniqueEmail = (label: string) => `${label}-${randomUUID().slice(0, 8)}@test.example`;

/** Saves a company's settings as its user, the way onboarding and Company settings do. */
export async function saveSettings(
  client: ReturnType<typeof anonClient>,
  over: Partial<Database["public"]["Functions"]["save_company_settings"]["Args"]> = {},
) {
  const [company, county] = await Promise.all([
    client.from("companies").select("name, updated_at").single(),
    client.from("counties").select("id").eq("name", "Loudoun").single(),
  ]);
  if (company.error) throw company.error;
  if (county.error) throw county.error;
  return client.rpc("save_company_settings", {
    p_version: company.data.updated_at,
    p_name: company.data.name,
    p_website: "",
    p_phone: "",
    p_employee_range: "",
    p_counties: [county.data.id],
    p_waitlist: [],
    p_specialties: ["office"],
    ...over,
  });
}

/**
 * Signs up, confirms, finishes setup and onboards through the public API, as a
 * real customer would. `onboard: false` stops before onboarding.
 */
export async function signUpConfirmed(
  metadata: Record<string, unknown>,
  email = uniqueEmail("user"),
  { onboard = true }: { onboard?: boolean } = {},
) {
  const link = await serviceClient().auth.admin.generateLink({
    type: "signup",
    email,
    password: randomUUID(),
    options: { data: metadata },
  });
  if (link.error) throw link.error;

  const client = anonClient();
  const verified = await client.auth.verifyOtp({
    token_hash: link.data.properties.hashed_token,
    type: "email",
  });
  if (verified.error) throw verified.error;
  const chosen = await client.auth.updateUser({ password: PASSWORD });
  if (chosen.error) throw chosen.error;

  const userId = link.data.user.id;
  const { full_name: name, company_name: company } = metadata;
  if (typeof company === "string") {
    const made = await client.rpc("create_my_company", {
      p_full_name: String(name),
      p_company_name: company,
    });
    if (made.error) throw made.error;
    if (onboard) {
      const saved = await saveSettings(client);
      if (saved.error) throw saved.error;
    }
  } else if (typeof name === "string") {
    const named = await serviceClient().from("users").update({ name }).eq("id", userId);
    if (named.error) throw named.error;
  }
  return { client, email, userId };
}

/** A confirmed account with a password, ready to be made an admin. */
export async function createConfirmedUser(email: string) {
  const service = serviceClient();
  const user = await service.auth.admin.createUser({ email, email_confirm: true });
  if (user.error) throw user.error;
  // Set afterwards: a password given before confirmation is discarded.
  const chosen = await service.auth.admin.updateUserById(user.data.user.id, { password: PASSWORD });
  if (chosen.error) throw chosen.error;
  return user.data.user.id;
}

/** A signed-in admin, as scripts/create-admin would leave one. */
export async function createAdmin() {
  const email = uniqueEmail("admin");
  const userId = await createConfirmedUser(email);
  const { error } = await serviceClient().from("platform_admins").insert({ user_id: userId });
  if (error) throw error;
  const client = anonClient();
  const signedIn = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signedIn.error) throw signedIn.error;
  return { client, userId, email, token: signedIn.data.session.access_token };
}

/** The one authority the migrations create. */
export async function loudounAuthority() {
  const { data, error } = await serviceClient()
    .from("permit_authorities")
    .select("id, county_id")
    .eq("name", "Loudoun County Department of Building and Development")
    .single();
  if (error) throw error;
  return data;
}

/** Everything the nine requirements ask of a draft, as the research screen sends it. */
export const completeDraft = (businessName: string) => ({
  businessName,
  businessType: "medical_office",
  addressConfirmation: "now",
  askForTitle: "Practice manager",
  reason: "Exam rooms need nightly cleaning.",
  evidenceSource: "permit_record",
  evidenceDetail: "Exam rooms",
  evidenceConfirmation: "now",
  contacts: {
    phone: { value: "703-555-0112", state: "verified", confirmation: "now" },
    email: { value: "", state: "not_researched", confirmation: "now" },
  },
  details: {},
});

/** A phone that follows from the name: two businesses sharing one would read as a duplicate. */
function ownPhone(draft: ReturnType<typeof completeDraft>) {
  const hash = [...draft.businessName].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9000, 7);
  draft.contacts.phone.value = `703-556-${1000 + hash}`;
  return draft;
}

/** Researches and qualifies a permit the way an admin does, and returns the lead's id. */
export async function qualifyPermit(
  admin: ReturnType<typeof anonClient>,
  permitId: string,
  businessName?: string,
) {
  const service = serviceClient();
  const find = async () => {
    const { data, error } = await service
      .from("lead_permits")
      .select("lead:leads!lead_permits_lead_id_fkey(id, business_name, updated_at)")
      .eq("permit_id", permitId)
      .maybeSingle();
    if (error) throw error;
    return data?.lead ?? null;
  };
  const before = await find();
  const saved = await admin.rpc("save_research", {
    p_permit_id: permitId,
    p_version: (before?.updated_at ?? null) as never,
    // Unnamed fixtures are different businesses, so each gets its own phone: sharing one
    // at the same location reads as a duplicate.
    p_values: businessName
      ? completeDraft(before?.business_name || businessName)
      : ownPhone(completeDraft(before?.business_name || `Qualified ${permitId}`)),
  });
  if (saved.error) throw saved.error;
  const lead = (await find())!;
  const { data, error } = await admin.rpc("qualify_lead", {
    p_lead_id: lead.id,
    p_version: lead.updated_at,
  });
  if (error) throw error;
  const status = (data as { status: string }).status;
  if (status !== "qualified") throw new Error(`Test lead did not qualify: ${JSON.stringify(data)}`);
  return lead.id;
}

/**
 * Puts a company in a subscription state by writing what would have been billed:
 * access is worked out from the billed periods.
 */
export async function subscribe(
  companyId: string,
  over: Partial<Database["public"]["Tables"]["company_subscriptions"]["Insert"]> = {},
) {
  const row = { company_id: companyId, status: "active", anchor_date: "2026-01-15", ...over };
  const service = serviceClient();
  const saved = await service.from("company_subscriptions").upsert(row);
  if (saved.error) throw saved.error;
  const cleared = await service.from("billing_periods").delete().eq("company_id", companyId);
  if (cleared.error) throw cleared.error;

  const now = new Date();
  const { startsAt, endsAt } =
    periodContaining(row.anchor_date, now) ?? billingPeriod(row.anchor_date, 0);
  const shift = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);
  const billed = (from: Date, to: Date, status: "paid" | "open") => ({
    company_id: companyId,
    stripe_subscription_id: "test",
    starts_at: from.toISOString(),
    ends_at: to.toISOString(),
    plan_cents: 15000,
    charged_cents: status === "paid" ? 15000 : 0,
    status,
  });
  let periods = [billed(startsAt, endsAt, "paid")];
  if (row.status === "canceled" && row.paid_through) {
    const end = new Date(row.paid_through);
    periods = [billed(end > now ? startsAt : shift(end, -30), end, "paid")];
  }
  if (row.status === "past_due") {
    const failed = new Date(row.past_due_since ?? now);
    const end = new Date(Math.max(shift(failed, 30).getTime(), shift(now, 1).getTime()));
    periods = [billed(shift(failed, -30), failed, "paid"), billed(failed, end, "open")];
  }
  const inserted = await service.from("billing_periods").insert(periods);
  if (inserted.error) throw inserted.error;
}

/** Takes away everything a company was billed. */
export async function unsubscribe(companyId: string) {
  const service = serviceClient();
  for (const table of ["billing_periods", "company_subscriptions"] as const) {
    const { error } = await service.from(table).delete().eq("company_id", companyId);
    if (error) throw error;
  }
}

/*
 * A sent lead can't be taken back by anyone, so removing test records means
 * lifting that guard, as the owner, inside the one transaction.
 */
const dropAssignments = (where: string) => `
  alter table public.lead_assignments disable trigger lead_assignments_delivery;
  delete from public.lead_assignments where ${where};
  alter table public.lead_assignments enable trigger lead_assignments_delivery;
`;

/** Permits are never deleted. Test records are removed the way imports are: hidden, and kept. */
export async function retirePermits(prefix: string) {
  const own = `(select id from public.permits where permit_number like ${sqlText(`${prefix}%`)})`;
  // No API key may write the lead tables, and both steps must land together.
  ownerSql(`
    begin;
    ${dropAssignments(`lead_id in (select lead_id from public.lead_permits where permit_id in ${own})`)}
    delete from public.early_watch where permit_id in ${own};
    delete from public.leads where id in
      (select lead_id from public.lead_permits where permit_id in ${own});
    update public.permits set removed_at = now(), research_status = 'new'
     where id in ${own} and removed_at is null;
    commit;
  `);
}

/** Removes the test users and the companies they created. */
export async function cleanUp(userIds: string[]) {
  const service = serviceClient();
  const memberships = await service
    .from("company_memberships")
    .select("company_id")
    .in("user_id", userIds);
  const companyIds = memberships.data?.map((m) => m.company_id) ?? [];
  if (companyIds.length) {
    // A company with a block history can't be deleted, and no API key may remove that history.
    const history = await service
      .from("company_status_events")
      .select("id", { count: "exact", head: true })
      .in("company_id", companyIds);
    if (history.count) {
      ownerSql(
        `delete from public.company_status_events where company_id in (${companyIds.map(sqlText).join(", ")})`,
      );
    }
    ownerSql(`
      begin;
      ${dropAssignments(`company_id in (${companyIds.map(sqlText).join(", ")})`)}
      commit;
    `);
    await service.from("companies").delete().in("id", companyIds);
  }
  for (const id of userIds) await service.auth.admin.deleteUser(id);
}
