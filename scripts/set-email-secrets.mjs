// Stores the email and billing secrets in the database, which checks them itself. Run it
// once when email is set up, and again if either is changed.
//   pnpm email:secrets
// Reads REPORT_SENDING_SECRET and, if you use the webhook, RESEND_WEBHOOK_SECRET
// and BILLING_SECRET from .env.local.
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
const sending = process.env.REPORT_SENDING_SECRET?.trim();
const webhook = process.env.RESEND_WEBHOOK_SECRET?.trim();
const billing = process.env.BILLING_SECRET?.trim();

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!url || !secretKey) fail("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local");
if (!sending && !billing) {
  fail("Set REPORT_SENDING_SECRET or BILLING_SECRET in .env.local: random text of 32 characters or more");
}

const supabase = createClient(url, secretKey, { auth: { persistSession: false } });
const stored = [];
async function store(name, rpc, value) {
  if (!value) return;
  const saved = await supabase.rpc(rpc, { p_secret: value });
  if (saved.error) fail(`${name} not saved: ${saved.error.message}`);
  stored.push(name);
}
await store("sending secret", "set_sending_secret", sending);
await store("webhook secret", "set_email_webhook_secret", webhook);
await store("billing secret", "set_billing_secret", billing);
console.log(`Saved the ${stored.join(", ")} to ${new URL(url).host}.`);
