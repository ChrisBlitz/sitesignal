import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { homePathFor, type Role } from "./routes";

export interface Viewer {
  userId: string;
  email: string;
  name: string;
  role: Role;
  company: { id: string; name: string } | null;
}

/**
 * Who is signed in, checked with the auth server. The role comes from database
 * tables that no user can write, never from the session's editable metadata.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const [profile, admin, membership] = await Promise.all([
    supabase.from("users").select("name").eq("id", user.id).maybeSingle(),
    supabase.from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("company_memberships")
      .select("company:companies(id, name)")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);
  const failed = profile.error ?? admin.error ?? membership.error;
  if (failed) throw new Error("Could not load your account", { cause: failed });

  const company = membership.data?.company ?? null;
  return {
    userId: user.id,
    email: user.email ?? "",
    name: profile.data?.name ?? "",
    role: admin.data ? "admin" : company ? "customer" : "incomplete",
    company,
  };
});

export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  return viewer;
}

/** Call in every admin page and admin action, not only in the layout. */
export async function requireAdmin(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (viewer.role !== "admin") redirect("/no-access");
  return viewer;
}

export async function requireCustomer(): Promise<Viewer & { company: { id: string; name: string } }> {
  const viewer = await requireViewer();
  if (viewer.role !== "customer" || !viewer.company) redirect(homePathFor(viewer.role));
  return { ...viewer, company: viewer.company };
}
