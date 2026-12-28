import "server-only";
import { createClient } from "@/lib/supabase/server";
import { containsPattern, type PermitFilters } from "@/lib/validation/permit";

export const PERMITS_PER_PAGE = 50;

/** Every query runs as the signed-in user, so row-level security applies. */
export async function listPermits({ q, county, status, page }: PermitFilters) {
  const supabase = await createClient();
  let query = supabase
    .from("permits")
    .select(
      "id, permit_number, address, city, project_type, issue_date, research_status, county:counties(name)",
      { count: "exact" },
    )
    .order("issue_date", { ascending: false })
    .order("permit_number", { ascending: false })
    .order("id");
  if (q) query = query.ilike("search_text", containsPattern(q));
  if (county) query = query.eq("county_id", county);
  if (status) query = query.eq("research_status", status);

  const from = (page - 1) * PERMITS_PER_PAGE;
  const { data, count, error } = await query.range(from, from + PERMITS_PER_PAGE - 1);
  // Asking for a page past the end is not a failure.
  if (error?.code === "PGRST103") return { rows: [], total: 0, pastEnd: true };
  if (error) throw new Error("Could not load permits", { cause: error });
  return { rows: data, total: count ?? 0, pastEnd: page > 1 && data.length === 0 };
}

/** For the sidebar. A failed count hides the number rather than the whole app. */
export async function countPermits(): Promise<number | null> {
  const supabase = await createClient();
  const { count, error } = await supabase.from("permits").select("id", { count: "exact", head: true });
  return error ? null : count;
}

export async function getPermit(id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("permits")
    .select("*, county:counties(name, is_live)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Could not load the permit", { cause: error });
  return data;
}

export async function listCounties() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("counties")
    .select("id, name, is_live")
    .order("is_live", { ascending: false })
    .order("name");
  if (error) throw new Error("Could not load counties", { cause: error });
  return data;
}

export async function listPermitEdits(permitId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("permit_edits")
    .select("id, editor_email, edited_at, changes")
    .eq("permit_id", permitId)
    .order("edited_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw new Error("Could not load the permit's history", { cause: error });
  return data;
}
