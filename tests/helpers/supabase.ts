import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/types/database";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const secretKey = process.env.SUPABASE_SECRET_KEY ?? "";

// These tests create and delete users, so they only ever run against a local database.
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
  throw new Error("Integration tests need the local Supabase URL in .env.local");
}

const options = { auth: { persistSession: false, autoRefreshToken: false } };

export const PASSWORD = "test-password-123";
export const serviceClient = () => createClient<Database>(url, secretKey, options);
export const anonClient = () => createClient<Database>(url, publishableKey, options);

export const uniqueEmail = (label: string) => `${label}-${randomUUID().slice(0, 8)}@test.example`;

/** Signs up, confirms and finishes setup through the public API, as a real customer would. */
export async function signUpConfirmed(metadata: Record<string, unknown>, email = uniqueEmail("user")) {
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

/** Researches and qualifies a permit the way an admin does, and returns the lead's id. */
export async function qualifyPermit(
  admin: ReturnType<typeof anonClient>,
  permitId: string,
  businessName = `Qualified ${permitId}`,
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
    p_values: completeDraft(before?.business_name || businessName),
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

/** Only an admin can reopen a qualified lead, so one is borrowed for the clean-up. */
async function reopenQualified(leadIds: string[]) {
  const service = serviceClient();
  const qualified = await service
    .from("leads")
    .select("main_permit_id, updated_at")
    .in("id", leadIds)
    .not("qualified_at", "is", null);
  if (qualified.error) throw qualified.error;
  if (!qualified.data.length) return;
  const admin = await createAdmin();
  for (const lead of qualified.data) {
    const { error } = await admin.client.rpc("reopen_research", {
      p_permit_id: lead.main_permit_id,
      p_version: lead.updated_at,
      p_reason: "Test clean-up",
    });
    if (error) throw error;
  }
  await cleanUp([admin.userId]);
}

/** Permits are never deleted. Test records are removed the way imports are: hidden, and kept. */
export async function retirePermits(prefix: string) {
  const service = serviceClient();
  const grouped = await service
    .from("lead_permits")
    .select("lead_id, permit:permits!inner(permit_number)")
    .like("permit.permit_number", `${prefix}%`);
  if (grouped.error) throw grouped.error;
  const leads = [...new Set(grouped.data.map((row) => row.lead_id))];
  if (leads.length) {
    await reopenQualified(leads);
    const removed = await service.from("leads").delete().in("id", leads);
    if (removed.error) throw removed.error;
  }
  const own = await service.from("permits").select("id").like("permit_number", `${prefix}%`);
  if (own.error) throw own.error;
  const waiting = await service
    .from("early_watch")
    .delete()
    .in("permit_id", own.data.map((row) => row.id));
  if (waiting.error) throw waiting.error;
  const { error } = await service
    .from("permits")
    .update({ removed_at: new Date().toISOString(), research_status: "new" })
    .like("permit_number", `${prefix}%`)
    .is("removed_at", null);
  if (error) throw error;
}

/** Removes the test users and the companies they created. */
export async function cleanUp(userIds: string[]) {
  const service = serviceClient();
  const memberships = await service
    .from("company_memberships")
    .select("company_id")
    .in("user_id", userIds);
  const companyIds = memberships.data?.map((m) => m.company_id) ?? [];
  if (companyIds.length) await service.from("companies").delete().in("id", companyIds);
  for (const id of userIds) await service.auth.admin.deleteUser(id);
}
