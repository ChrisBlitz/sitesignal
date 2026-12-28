import { AppShell } from "@/components/layout/app-shell";
import { requireCustomer } from "@/lib/permissions";
import { initialsFor } from "@/lib/permissions/routes";
import { signOut } from "../(auth)/actions";

export default async function CustomerLayout({ children }: LayoutProps<"/">) {
  const viewer = await requireCustomer();
  return (
    <AppShell
      variant="customer"
      user={{
        initials: initialsFor(viewer.name, viewer.email),
        name: viewer.name || viewer.email,
        detail: viewer.company.name,
      }}
      onLogout={signOut}
      banner={
        viewer.company.blocked ? (
          <p role="status" className="border-b border-warning/40 px-8 py-2 text-warning-foreground phone:px-4">
            Your account is on hold. Contact us.
          </p>
        ) : null
      }
    >
      {children}
    </AppShell>
  );
}
