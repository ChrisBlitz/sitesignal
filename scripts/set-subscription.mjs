// Gives a company a subscription on a local database, so matching can be tried
// before payments exist (M17). Never for a real customer.
//   pnpm subscription:set owner@example.com active|past_due|canceled|none [anchor YYYY-MM-DD]
import { createClient } from "@supabase/supabase-js";

const [email, status, anchorArg] = process.argv.slice(2);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const secretKey = process.env.SUPABASE_SECRET_KEY;

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!email?.includes("@") || !["active", "past_due", "canceled", "none"].includes(status)) {
  fail("Usage: pnpm subscription:set <owner email> active|past_due|canceled|none [YYYY-MM-DD]");
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
  fail("This only runs against a local database.");
}
if (!secretKey) fail("Set SUPABASE_SECRET_KEY in .env.local");

const supabase = createClient(url, secretKey, { auth: { persistSession: false } });

const user = await supabase
  .from("users")
  .select("id")
  .eq("email", email.trim().toLowerCase())
  .maybeSingle();
if (user.error || !user.data) fail("No account has that email.");
const membership = await supabase
  .from("company_memberships")
  .select("company_id")
  .eq("user_id", user.data.id)
  .maybeSingle();
if (membership.error || !membership.data) fail("That account has no company.");
const companyId = membership.data.company_id;

// Access is worked out from billed periods, so those are what get written.
const cleared = await supabase.from("billing_periods").delete().eq("company_id", companyId);
if (cleared.error) fail(cleared.error.message);
if (status === "none") {
  const removed = await supabase.from("company_subscriptions").delete().eq("company_id", companyId);
  if (removed.error) fail(removed.error.message);
} else {
  const day = 86_400_000;
  const now = Date.now();
  const at = (ms) => new Date(ms).toISOString();
  // The period holding now started on the anchor, or a day ago.
  let starts = anchorArg ? Date.parse(`${anchorArg}T17:00:00Z`) : now - day;
  while (starts + 30 * day <= now) starts += 30 * day;
  const row = (from, state) => ({
    company_id: companyId,
    stripe_subscription_id: "local-test",
    starts_at: at(from),
    ends_at: at(from + 30 * day),
    plan_cents: 15000,
    charged_cents: state === "paid" ? 15000 : 0,
    status: state,
  });
  const periods =
    status === "past_due" ? [row(starts - 30 * day, "paid"), row(starts, "open")] : [row(starts, "paid")];
  const billed = await supabase.from("billing_periods").insert(periods);
  if (billed.error) fail(billed.error.message);
  const saved = await supabase.from("company_subscriptions").upsert({
    company_id: companyId,
    status,
    anchor_date: at(starts).slice(0, 10),
    paid_through: at(starts + 30 * day),
    cancel_at: status === "canceled" ? at(starts + 30 * day) : null,
  });
  if (saved.error) fail(saved.error.message);
}
console.log(`Subscription for ${email}: ${status}.`);
