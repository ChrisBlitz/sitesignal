import "server-only";
import { createClient } from "@/lib/supabase/server";
import { ACCOUNT_STATUSES, type AccountStatus } from "@/lib/ui/statuses";
import { containsPattern } from "@/lib/validation/permit";

export const COMPANIES_PER_PAGE = 50;

const COMPANY = `id, name, website, phone, employee_range, onboarded_at, blocked_at, created_at,
  updated_at, account_status,
  areas:company_counties(county:counties(id, name, is_live)),
  waitlist:company_waitlist(county:counties(id, name, is_live)),
  specialties:company_specialties(specialty)`;

/** Every query runs as the signed-in user, so row-level security applies. */
export async function getCompany(id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("companies").select(COMPANY).eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load the company", { cause: error });
  return data;
}

export async function listCompanies({
  q,
  status,
  page,
}: {
  q: string;
  status: AccountStatus | "";
  page: number;
}) {
  const supabase = await createClient();
  let query = supabase
    .from("companies")
    .select(`${COMPANY}, members:company_memberships(user:users(email))`, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id");
  if (q) query = query.filter("company_search", "ilike", containsPattern(q));
  if (status) query = query.filter("account_status", "eq", status);

  const from = (page - 1) * COMPANIES_PER_PAGE;
  const { data, count, error } = await query.range(from, from + COMPANIES_PER_PAGE - 1);
  // Asking for a page past the end is not a failure.
  if (error?.code === "PGRST103") return { rows: [], total: 0, pastEnd: true };
  if (error) throw new Error("Could not load customers", { cause: error });
  return { rows: data, total: count ?? 0, pastEnd: page > 1 && data.length === 0 };
}

export function parseCompanyFilters(params: Record<string, string | string[] | undefined>) {
  const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");
  const status = one(params.status);
  const page = Number(one(params.page));
  return {
    q: one(params.q).trim().slice(0, 100),
    status: Object.hasOwn(ACCOUNT_STATUSES, status) ? (status as AccountStatus) : ("" as const),
    page: Number.isInteger(page) && page > 0 && page < 100_000 ? page : 1,
  };
}

export async function getCompanyContacts(companyId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("company_memberships")
    .select("user:users(name, email)")
    .eq("company_id", companyId);
  if (error) throw new Error("Could not load the company's users", { cause: error });
  return data.flatMap((row) => (row.user ? [row.user] : []));
}

export async function listStatusEvents(companyId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("company_status_events")
    .select("id, blocked, reason, actor_email, at")
    .eq("company_id", companyId)
    .order("id", { ascending: false });
  if (error) throw new Error("Could not load the company's history", { cause: error });
  return data;
}
