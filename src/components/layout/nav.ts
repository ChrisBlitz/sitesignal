import {
  Building2,
  ClipboardCheck,
  Clock,
  Flag,
  Gauge,
  ListChecks,
  CreditCard,
  FileText,
  House,
  Network,
  Search,
  Sparkles,
  Settings2,
  Stamp,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  /** Shorter label for the phone tab bar. */
  short?: string;
  icon: LucideIcon;
}

export type AppVariant = "customer" | "admin";

export const NAV: Record<AppVariant, NavItem[]> = {
  customer: [
    { href: "/dashboard", label: "Overview", icon: House },
    { href: "/leads", label: "Leads", icon: Building2 },
    { href: "/reports", label: "Reports", icon: FileText },
    { href: "/settings", label: "Company settings", short: "Settings", icon: Settings2 },
    { href: "/billing", label: "Billing", icon: CreditCard },
  ],
  admin: [
    { href: "/admin", label: "Overview", icon: House },
    { href: "/admin/operations", label: "Operations", short: "Ops", icon: Gauge },
    { href: "/admin/queue", label: "Work queue", short: "Queue", icon: ListChecks },
    { href: "/admin/permits", label: "Permits", icon: Stamp },
    { href: "/admin/research", label: "Lead research", icon: Search },
    { href: "/admin/auto-research", label: "Auto research", short: "Auto", icon: Sparkles },
    { href: "/admin/verification", label: "Verification", icon: ClipboardCheck },
    { href: "/admin/leads", label: "Qualified leads", icon: Building2 },
    { href: "/admin/early-watch", label: "Early Watch", icon: Clock },
    { href: "/admin/customers", label: "Customers", icon: Users },
    { href: "/admin/matching", label: "Matching", icon: Network },
    { href: "/admin/disputes", label: "Disputes", icon: Flag },
    { href: "/admin/reports", label: "Reports", icon: FileText },
    { href: "/admin/billing", label: "Billing", icon: CreditCard },
  ],
};

/** The section root matches only itself; other items also match their sub-pages. */
export function isActive(href: string, pathname: string): boolean {
  if (href === "/admin") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
