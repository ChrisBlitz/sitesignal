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

/** Signs up through the public API and confirms, as a real customer would. */
export async function signUpConfirmed(metadata: Record<string, unknown>, email = uniqueEmail("user")) {
  const link = await serviceClient().auth.admin.generateLink({
    type: "signup",
    email,
    password: PASSWORD,
    options: { data: metadata },
  });
  if (link.error) throw link.error;

  const client = anonClient();
  const verified = await client.auth.verifyOtp({
    token_hash: link.data.properties.hashed_token,
    type: "email",
  });
  if (verified.error) throw verified.error;
  return { client, email, userId: link.data.user.id };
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
