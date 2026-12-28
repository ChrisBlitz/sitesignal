// Provisions an internal admin. Run by hand, never from the app:
//   pnpm admin:create person@example.com "Full Name"
// Prints a one-time link where that person chooses a password.
import { createClient } from "@supabase/supabase-js";

const [email, name] = process.argv.slice(2);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!email?.includes("@") || !name?.trim()) fail('Usage: pnpm admin:create <email> "<full name>"');
if (!url || !secretKey) fail("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local");

const supabase = createClient(url, secretKey, { auth: { persistSession: false } });
const address = email.trim().toLowerCase();

const existing = await supabase.from("users").select("id").eq("email", address).maybeSingle();
if (existing.error) fail(`Could not check for an existing account: ${existing.error.message}`);

let userId = existing.data?.id;
if (!userId) {
  const created = await supabase.auth.admin.createUser({
    email: address,
    // The password is chosen through the link below.
    email_confirm: true,
  });
  if (created.error) fail(`Could not create the account: ${created.error.message}`);
  userId = created.data.user.id;

  const named = await supabase.from("users").update({ name: name.trim() }).eq("id", userId);
  if (named.error) fail(`Account created, but not named: ${named.error.message}`);
}

const admin = await supabase.from("platform_admins").upsert({ user_id: userId });
if (admin.error) fail(`Could not make this account an admin: ${admin.error.message}`);

const link = await supabase.auth.admin.generateLink({ type: "recovery", email: address });
if (link.error) fail(`Admin created, but no link: ${link.error.message}`);

console.log(`${address} is now an admin.`);
console.log("Send this one-time link to them privately. It expires in an hour:");
console.log(
  `${appUrl}/auth/confirm?token_hash=${link.data.properties.hashed_token}&type=recovery`,
);
