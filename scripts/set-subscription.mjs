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

if (status === "none") {
  const removed = await supabase.from("company_subscriptions").delete().eq("company_id", companyId);
  if (removed.error) fail(removed.error.message);
} else {
  const now = new Date();
  const inAMonth = new Date(now.getTime() + 30 * 86_400_000);
  const saved = await supabase.from("company_subscriptions").upsert({
    company_id: companyId,
    status,
    anchor_date:
      anchorArg ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now),
    paid_through: inAMonth.toISOString(),
    past_due_since: status === "past_due" ? now.toISOString() : null,
  });
  if (saved.error) fail(saved.error.message);
}
console.log(`Subscription for ${email}: ${status}.`);
