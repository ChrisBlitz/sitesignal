import Link from "next/link";
import { companyFormData } from "@/components/company/form-data";
import { AppShell } from "@/components/layout/app-shell";
import { requireCustomer } from "@/lib/permissions";
import { initialsFor } from "@/lib/permissions/routes";
import { SPECIALTIES } from "@/lib/domain";
import { todayLabel } from "@/lib/ui/today";
import { signOut } from "../(auth)/actions";

export default async function CustomerLayout({ children }: LayoutProps<"/">) {
  const viewer = await requireCustomer();
  const { saved, counties } = await companyFormData(viewer.company.id);
  const area = counties
    .filter((county) => saved.counties.includes(county.id))
    .map((county) => `${county.name} County`)
    .join(", ");
  const specialties = saved.specialties.map((key) => SPECIALTIES[key]).join(" · ");
  return (
    <AppShell
      variant="customer"
      today={todayLabel()}
      aside={
        area ? (
          <div className="rounded-md border p-3">
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Service area</p>
            <p className="mt-1 text-xs font-semibold">{area}</p>
            <p className="text-xs text-muted-foreground">{specialties}</p>
            <Link href="/settings" className="text-xs font-semibold text-primary">
              Edit company →
            </Link>
          </div>
        ) : null
      }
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
