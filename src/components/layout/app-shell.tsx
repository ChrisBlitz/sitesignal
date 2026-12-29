"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "cn";
import { ChevronDown, LogOut, User } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { mayLeave, useUnsaved } from "@/lib/ui/unsaved";
import { Logo } from "./logo";
import { isActive, NAV, type AppVariant } from "./nav";

export interface ShellUser {
  initials: string;
  name: string;
  detail: string;
}

interface AppShellProps {
  variant: AppVariant;
  user: ShellUser;
  /** Numbers shown beside nav items, keyed by href. */
  counts?: Record<string, number>;
  /** Overrides the current path. Used by the design reference pages. */
  currentPath?: string;
  onLogout?: () => void;
  banner?: ReactNode;
  children: ReactNode;
}

function AdminBadge() {
  return (
    <span className="rounded-sm border border-white/25 px-1.5 text-xs text-navy-foreground">
      Admin
    </span>
  );
}

function LogoutButton({ onLogout, className }: { onLogout?: () => void; className: string }) {
  const unsaved = useUnsaved();
  return (
    <ConfirmDialog
      title="Log out?"
      description={
        unsaved
          ? "Your unsaved changes will be lost. You'll need your email and password to sign in again."
          : "You'll need your email and password to sign in again."
      }
      confirmLabel="Log out"
      cancelLabel="Stay signed in"
      onConfirm={onLogout}
      trigger={
        <button type="button" className={className} title="Log out">
          <LogOut aria-hidden="true" className="size-4 shrink-0" />
          <span className="compact:sr-only">Log out</span>
        </button>
      }
    />
  );
}

const railItem =
  "flex h-[35px] w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-navy-foreground hover:bg-white/5 hover:text-white compact:justify-center compact:px-0";
const activeItem = "bg-navy-active font-medium text-white";

export function AppShell({
  variant,
  user,
  counts,
  currentPath,
  onLogout,
  banner,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const path = currentPath ?? pathname;
  const items = NAV[variant];
  const admin = variant === "admin";
  const background = admin ? "bg-navy-dark" : "bg-navy";
  const current = items.find((item) => isActive(item.href, path));

  return (
    <div className="grid min-h-screen grid-cols-[240px_minmax(0,1fr)] compact:grid-cols-[60px_minmax(0,1fr)] print:block phone:block">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      {/* Desktop sidebar; an icon rail from 1100px down. */}
      <aside
        className={cn(
          "sticky top-0 flex h-screen flex-col overflow-y-auto px-3 py-4 text-white compact:px-2 print:hidden phone:hidden",
          background,
        )}
      >
        <div className="mb-5 flex items-center gap-2 px-2.5 compact:justify-center compact:px-0">
          <Logo compactHidesName />
          {admin ? (
            <span className="compact:hidden">
              <AdminBadge />
            </span>
          ) : null}
        </div>

        <nav aria-label="Main" className="grid gap-0.5">
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              title={item.label}
              aria-current={item === current ? "page" : undefined}
              className={cn(railItem, item === current && activeItem)}
            >
              <item.icon aria-hidden="true" className="size-4 shrink-0" />
              <span className="compact:sr-only">{item.label}</span>
              {counts?.[item.href] !== undefined ? (
                <span className="ml-auto text-xs text-navy-muted compact:hidden">
                  {counts[item.href]}
                </span>
              ) : null}
            </Link>
          ))}
        </nav>

        {/* minmax(0,…) lets a long name or email be cut short instead of widening the sidebar. */}
        <div className="mt-auto grid grid-cols-[minmax(0,1fr)] gap-0.5 border-t border-white/10 pt-3">
          <div className="mb-1 flex items-center gap-2.5 px-2 compact:justify-center compact:px-0">
            <span
              aria-hidden="true"
              className="grid size-[30px] shrink-0 place-items-center rounded-md bg-navy-active text-xs font-semibold"
            >
              {user.initials}
            </span>
            <span className="min-w-0 compact:sr-only">
              <span className="block truncate" title={user.name}>{user.name}</span>
              <span className="block truncate text-xs text-navy-muted" title={user.detail}>
                {user.detail}
              </span>
            </span>
          </div>
          {admin ? null : (
            <Link
              href="/account"
              title="Account settings"
              aria-current={isActive("/account", path) ? "page" : undefined}
              className={cn(railItem, isActive("/account", path) && activeItem)}
            >
              <User aria-hidden="true" className="size-4 shrink-0" />
              <span className="compact:sr-only">Account settings</span>
            </Link>
          )}
          <LogoutButton onLogout={onLogout} className={railItem} />
        </div>
      </aside>

      {/* Phone header. */}
      <header className={cn("hidden px-3 pt-2 pb-3 text-white phone:block print:hidden!", background)}>
        <div className="flex min-h-11 items-center gap-2 px-1">
          <Logo />
          {admin ? <AdminBadge /> : null}
          <div className="ml-auto flex min-w-0 items-center gap-1">
            {admin ? (
              <div className="relative min-w-0">
                <select
                  aria-label="Go to section"
                  value={current?.href ?? ""}
                  onChange={(event) => {
                    if (mayLeave()) router.push(event.target.value);
                  }}
                  className="h-11 w-40 max-w-full appearance-none rounded-lg border border-white/25 bg-navy-dark pr-7 pl-2 text-base text-white"
                >
                  {items.map((item) => (
                    <option key={item.href} value={item.href}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2"
                />
              </div>
            ) : (
              <Link
                href="/account"
                aria-label="Account settings"
                className="grid size-11 place-items-center rounded-md text-navy-foreground"
              >
                <User aria-hidden="true" className="size-5" />
              </Link>
            )}
            <LogoutButton
              onLogout={onLogout}
              className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-md text-navy-foreground [&>span]:sr-only [&>svg]:size-5"
            />
          </div>
        </div>
        {admin ? null : (
          <nav aria-label="Main" className="mt-2 grid grid-cols-5 gap-1">
            {items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item === current ? "page" : undefined}
                className={cn(
                  "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-xs text-navy-foreground",
                  item === current && activeItem,
                )}
              >
                <item.icon aria-hidden="true" className="size-5" />
                {item.short ?? item.label}
              </Link>
            ))}
          </nav>
        )}
      </header>

      <div className="min-w-0">
        <div className="print:hidden">{banner}</div>
        <main id="content" className="px-8 py-6 print:p-0 phone:px-4">
          {children}
        </main>
      </div>
    </div>
  );
}
