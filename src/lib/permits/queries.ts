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
      "id, permit_number, address, city, project_type, issue_date, research_status, display_status, county:counties(name)",
      { count: "exact" },
    )
    .is("removed_at", null)
    .order("issue_date", { ascending: false })
    .order("permit_number", { ascending: false })
    .order("id");
  if (q) query = query.ilike("search_text", containsPattern(q));
  if (county) query = query.eq("county_id", county);
  // The computed status, so a lead marked incorrect never counts as qualified.
  if (status) query = query.filter("display_status", "eq", status);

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
  const { count, error } = await supabase.from("permits").select("id", { count: "exact", head: true })
    .is("removed_at", null);
  return error ? null : count;
}

export async function getPermit(id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("permits")
    .select("*, display_status, county:counties(name, is_live), authority:permit_authorities(name)")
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
    .select("id, editor_email, edited_at, changes, kind, reason")
    .eq("permit_id", permitId)
    .order("edited_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw new Error("Could not load the permit's history", { cause: error });
  return data;
}

/** Active authorities with every accepted spelling. */
export async function listAuthorities() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("permit_authorities")
    .select("id, name, county_id, spellings:permit_authority_aliases(alias)")
    .eq("active", true)
    .order("name");
  if (error) throw new Error("Could not load issuing authorities", { cause: error });
  return data.map(({ id, name, county_id, spellings }) => ({
    id,
    name,
    countyId: county_id,
    aliases: spellings.map((s) => s.alias),
  }));
}

/** What the add and edit forms offer: only places an active authority covers. */
export async function listPermitFormOptions() {
  const [counties, authorities] = await Promise.all([listCounties(), listAuthorities()]);
  return {
    authorities: authorities.map(({ id, name }) => ({ id, name })),
    counties: counties.filter((county) => authorities.some((a) => a.countyId === county.id)),
  };
}

export const IMPORTS_SHOWN = 50;

/** Recent imports, each with how many of its permits can still be removed. */
export async function listImports() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("permit_imports")
    .select("*, removable:permits(count)")
    .is("removable.removed_at", null)
    .eq("removable.research_status", "new")
    .order("imported_at", { ascending: false })
    .order("id")
    .limit(IMPORTS_SHOWN);
  if (error) throw new Error("Could not load imports", { cause: error });
  return data.map(({ removable, ...row }) => ({ ...row, removable: removable[0]?.count ?? 0 }));
}

/** Every county row kept for a permit, newest first. */
export async function listCountyRecords(permitId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("county_permit_records")
    .select("*")
    .eq("permit_id", permitId)
    .order("seq", { ascending: false });
  if (error) throw new Error("Could not load the county's records", { cause: error });
  return data;
}

export const CHANGES_SHOWN = 100;

/** County changes nobody has looked at yet, oldest first. */
export async function listOpenCountyChanges() {
  const supabase = await createClient();
  const { data, count, error } = await supabase
    .from("county_permit_records")
    .select(
      "id, file_name, created_at, differences, permit:permits!inner(id, permit_number, address, city)",
      { count: "exact" },
    )
    .eq("needs_review", true)
    .is("reviewed_at", null)
    .is("permit.removed_at", null)
    .order("seq")
    .limit(CHANGES_SHOWN);
  if (error) throw new Error("Could not load county changes", { cause: error });
  return { rows: data, total: count ?? 0 };
}

/** Rows of county files that were never imported, each file counted once. */
export async function countCountyLeftOut() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("permit_imports")
    .select("file_sha256, left_out_count")
    .eq("format", "county")
    .order("imported_at")
    .limit(1000);
  if (error) throw new Error("Could not load imports", { cause: error });
  const perFile = new Map(data.map((row) => [row.file_sha256, row.left_out_count]));
  return [...perFile.values()].reduce((sum, count) => sum + count, 0);
}
