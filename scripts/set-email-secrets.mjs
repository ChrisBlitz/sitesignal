// Stores the two email secrets in the database, which checks them itself. Run it
// once when email is set up, and again if either is changed.
//   pnpm email:secrets
// Reads REPORT_SENDING_SECRET and, if you use the webhook, RESEND_WEBHOOK_SECRET
// from .env.local.
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
const sending = process.env.REPORT_SENDING_SECRET?.trim();
const webhook = process.env.RESEND_WEBHOOK_SECRET?.trim();

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!url || !secretKey) fail("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local");
if (!sending) fail("Set REPORT_SENDING_SECRET in .env.local: any random text of 32 characters or more");

const supabase = createClient(url, secretKey, { auth: { persistSession: false } });
const saved = await supabase.rpc("set_sending_secret", { p_secret: sending });
if (saved.error) fail(`Not saved: ${saved.error.message}`);
if (webhook) {
  const hook = await supabase.rpc("set_email_webhook_secret", { p_secret: webhook });
  if (hook.error) fail(`Webhook secret not saved: ${hook.error.message}`);
}
console.log(
  `Saved the sending secret${webhook ? " and the webhook secret" : ""} to ${new URL(url).host}.`,
);
