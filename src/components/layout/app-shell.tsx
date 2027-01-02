"use client";

import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "cn";
import { ChevronDown, LogOut, User } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { mayLeave, useUnsaved } from "@/lib/ui/unsaved";
import { Logo } from "./logo";
import { currentItem, isActive, NAV, type AppVariant } from "./nav";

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
  /** Today's date, shown in the top bar. */
  today?: string;
  /** A short note under the navigation, such as the service area. */
  aside?: ReactNode;
  children: ReactNode;
}

function AdminBadge() {
  return (
    <span className="rounded-sm bg-navy px-1.5 py-0.5 font-mono text-[10px] uppercase text-white">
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
  "flex h-8 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-muted-foreground hover:bg-surface hover:text-foreground compact:justify-center compact:px-0";
const activeItem = "bg-tint font-semibold text-primary hover:bg-tint hover:text-primary";

export function AppShell({
  variant,
  user,
  counts,
  currentPath,
  onLogout,
  banner,
  today,
  aside,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const path = currentPath ?? pathname;
  const items = NAV[variant];
  const admin = variant === "admin";
  const current = currentItem(items, path);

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
          "sticky top-0 flex h-screen flex-col overflow-y-auto border-r bg-background px-3 py-4 compact:px-2 print:hidden phone:hidden",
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

        <nav aria-label="Main" className="grid min-h-0 shrink content-start gap-0.5 overflow-y-auto">
          {items.map((item, index) => (
            <Fragment key={item.href}>
              {item.group && item.group !== items[index - 1]?.group ? (
                <p
                  aria-hidden="true"
                  className="mt-3 px-2.5 pb-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground first:mt-0 compact:hidden"
                >
                  {item.group}
                </p>
              ) : null}
              <Link
                href={item.href}
                title={item.label}
                aria-current={item === current ? "page" : undefined}
                className={cn(railItem, item === current && activeItem)}
              >
                <item.icon aria-hidden="true" className="hidden size-4 shrink-0 compact:block" />
                <span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-current compact:hidden" />
                <span className="compact:sr-only">{item.label}</span>
                {counts?.[item.href] !== undefined ? (
                  <span className="ml-auto font-mono text-xs compact:hidden">{counts[item.href]}</span>
                ) : null}
              </Link>
            </Fragment>
          ))}
        </nav>

        {aside ? <div className="mt-6 compact:hidden">{aside}</div> : null}

        {/* minmax(0,…) lets a long name or email be cut short instead of widening the sidebar. */}
        <div className="mt-auto grid shrink-0 grid-cols-[minmax(0,1fr)] gap-0.5 border-t pt-3">
          <div className="mb-1 flex items-center gap-2.5 px-2 compact:justify-center compact:px-0">
            <span
              aria-hidden="true"
              className="grid size-[30px] shrink-0 place-items-center rounded-full bg-tint text-xs font-semibold text-primary"
            >
              {user.initials}
            </span>
            <span className="min-w-0 compact:sr-only">
              <span className="block truncate" title={user.name}>{user.name}</span>
              <span className="block truncate text-xs text-muted-foreground" title={user.detail}>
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
      <header className="hidden border-b bg-background px-3 pt-2 pb-3 phone:block print:hidden!">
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
                  className="h-11 w-40 max-w-full appearance-none rounded-md border border-input bg-background pr-7 pl-2 text-base"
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
                className="grid size-11 place-items-center rounded-md text-muted-foreground"
              >
                <User aria-hidden="true" className="size-5" />
              </Link>
            )}
            <LogoutButton
              onLogout={onLogout}
              className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground [&>span]:sr-only [&>svg]:size-5"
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
                  "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-md text-xs text-muted-foreground",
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

      <div className="flex min-w-0 flex-col bg-app print:bg-background">
        <div aria-hidden="true" className="flex h-[62px] shrink-0 items-center gap-3 border-b bg-background px-6 phone:hidden print:hidden">
          <span className="text-muted-foreground">{admin ? "Admin workspace" : "Workspace"}</span>
          <span className="text-muted-foreground">/</span>
          <span className="font-semibold">{current?.label ?? "Account"}</span>
          <span className="ml-auto font-mono text-xs uppercase text-muted-foreground">{today}</span>
          <span className="grid size-8 place-items-center rounded-full bg-navy text-xs font-semibold text-white">
            {user.initials}
          </span>
        </div>
        <div className="print:hidden">{banner}</div>
        <main id="content" className="w-full max-w-[1200px] px-6 py-7 print:p-0 phone:px-4">
          {children}
        </main>
      </div>
    </div>
  );
}
