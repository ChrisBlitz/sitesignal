import {
  Building2,
  ChartColumn,
  ClipboardCheck,
  Diff,
  Fingerprint,
  History,
  Phone,
  Upload,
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
  /** Sidebar heading this item sits under. */
  group?: string;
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
    { href: "/admin", label: "Overview", icon: House, group: "Overview & workflow" },
    { href: "/admin/operations", label: "Operations", short: "Ops", icon: Gauge, group: "Overview & workflow" },
    { href: "/admin/queue", label: "Work queue", short: "Queue", icon: ListChecks, group: "Overview & workflow" },
    { href: "/admin/leads", label: "Qualified leads", icon: Building2, group: "Overview & workflow" },
    { href: "/admin/early-watch", label: "Early Watch", icon: Clock, group: "Overview & workflow" },
    { href: "/admin/matching", label: "Matching", icon: Network, group: "Overview & workflow" },
    { href: "/admin/disputes", label: "Disputes", icon: Flag, group: "Overview & workflow" },
    { href: "/admin/billing", label: "Billing", icon: CreditCard, group: "Overview & workflow" },
    { href: "/admin/permits", label: "Permits", icon: Stamp, group: "Permits" },
    { href: "/admin/permits/import", label: "Import permits", icon: Upload, group: "Permits" },
    { href: "/admin/permits/imports", label: "Import history", icon: History, group: "Permits" },
    { href: "/admin/permits/changes", label: "Permit changes", icon: Diff, group: "Permits" },
    { href: "/admin/research", label: "Lead research", icon: Search, group: "Research & verification" },
    { href: "/admin/research/contacts", label: "Contact research", icon: Phone, group: "Research & verification" },
    { href: "/admin/research/identities", label: "Identity matching", icon: Fingerprint, group: "Research & verification" },
    { href: "/admin/research/summary", label: "Research summary", icon: ChartColumn, group: "Research & verification" },
    { href: "/admin/auto-research", label: "Auto research", short: "Auto", icon: Sparkles, group: "Research & verification" },
    { href: "/admin/verification", label: "Verification", icon: ClipboardCheck, group: "Research & verification" },
    { href: "/admin/customers", label: "Customers", icon: Users, group: "Customers & reports" },
    { href: "/admin/reports", label: "Reports", icon: FileText, group: "Customers & reports" },
  ],
};

/** The section root matches only itself; other items also match their sub-pages. */
export function isActive(href: string, pathname: string): boolean {
  if (href === "/admin") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The most specific item for a path, so a sub-page with its own entry wins over its section. */
export function currentItem(items: NavItem[], pathname: string): NavItem | undefined {
  return items
    .filter((item) => isActive(item.href, pathname))
    .sort((a, b) => b.href.length - a.href.length)[0];
}
