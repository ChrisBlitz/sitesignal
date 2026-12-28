import { AppShell } from "@/components/layout/app-shell";
import { requireAdmin } from "@/lib/permissions";
import { initialsFor } from "@/lib/permissions/routes";
import { signOut } from "../(auth)/actions";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const viewer = await requireAdmin();
  return (
    <AppShell
      variant="admin"
      user={{
        initials: initialsFor(viewer.name, viewer.email),
        name: viewer.name || viewer.email,
        detail: "Internal access",
      }}
      onLogout={signOut}
    >
      {children}
    </AppShell>
  );
}
