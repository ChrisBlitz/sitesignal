import { AppShell } from "@/components/layout/app-shell";
import { requireAdmin } from "@/lib/permissions";
import { countQueue } from "@/lib/leads/queries";
import { countPermits } from "@/lib/permits/queries";
import { initialsFor } from "@/lib/permissions/routes";
import { signOut } from "../(auth)/actions";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const viewer = await requireAdmin();
  const [permits, queue] = await Promise.all([countPermits(), countQueue()]);
  const counts = {
    ...(permits === null ? {} : { "/admin/permits": permits }),
    ...(queue === null ? {} : { "/admin/research": queue }),
  };
  return (
    <AppShell
      variant="admin"
      counts={counts}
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
