import type { ReactNode } from "react";
import Link from "next/link";
import { publicSiteEnabled } from "@/lib/public-site";
import { Logo } from "./logo";

/** The split screen used before someone reaches their workspace. */
export function AuthShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="grid flex-1 lg:grid-cols-[5fr_7fr]">
      <aside className="hidden flex-col justify-between bg-navy p-10 text-white lg:flex">
        <Logo />
        <div className="max-w-md">
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-logo-accent">Loudoun County, Virginia</p>
          <p className="mt-4 text-3xl font-semibold leading-tight">
            Useful local prospects start with a verified detail.
          </p>
          <p className="mt-4 text-navy-foreground">
            Commercial permit research for cleaning companies serving offices and medical spaces.
          </p>
        </div>
        <p className="font-mono text-[11px] text-navy-muted">SOLID = CHECKED / DASHED = ESTIMATE</p>
      </aside>
      <main className="flex min-h-screen flex-col justify-center bg-app px-5 py-10">
        <div className={`mx-auto w-full ${wide ? "max-w-2xl" : "max-w-md"}`}>
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.13em] text-primary">Customer access</p>
          {children}
          {publicSiteEnabled() ? (
            <p className="mt-10 flex gap-4 border-t pt-4 text-xs text-muted-foreground">
              <Link href="/terms" className="inline-flex items-center underline phone:min-h-11">Terms</Link>
              <Link href="/privacy" className="inline-flex items-center underline phone:min-h-11">Privacy</Link>
            </p>
          ) : null}
        </div>
      </main>
    </div>
  );
}
