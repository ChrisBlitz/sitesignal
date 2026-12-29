// Stores the Resend webhook's signing secret in the database, which checks every
// webhook against it. Run it again if the secret is rotated.
//   pnpm webhook:secret   (reads RESEND_WEBHOOK_SECRET from .env.local)
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
const signing = process.env.RESEND_WEBHOOK_SECRET?.trim();

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!url || !secretKey) fail("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local");
if (!signing) fail("Set RESEND_WEBHOOK_SECRET in .env.local (it starts with whsec_)");

const supabase = createClient(url, secretKey, { auth: { persistSession: false } });
const { error } = await supabase.rpc("set_email_webhook_secret", { p_secret: signing });
if (error) fail(`Not saved: ${error.message}`);
console.log(`Saved the webhook secret to ${new URL(url).host}.`);
