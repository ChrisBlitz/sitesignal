import { AppShell } from "@/components/layout/app-shell";
import { requireAdmin } from "@/lib/permissions";
import { countDecided, countQueue } from "@/lib/leads/queries";
import { countPermits } from "@/lib/permits/queries";
import { initialsFor } from "@/lib/permissions/routes";
import { todayLabel } from "@/lib/ui/today";
import { signOut } from "../(auth)/actions";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const viewer = await requireAdmin();
  const [permits, queue, decided] = await Promise.all([
    countPermits(),
    countQueue(),
    countDecided(),
  ]);
  const counts = {
    ...(permits === null ? {} : { "/admin/permits": permits }),
    ...(queue === null ? {} : { "/admin/research": queue }),
    ...(decided.qualified === null ? {} : { "/admin/leads": decided.qualified }),
    ...(decided.earlyWatch === null ? {} : { "/admin/early-watch": decided.earlyWatch }),
  };
  return (
    <AppShell
      variant="admin"
      today={todayLabel()}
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
