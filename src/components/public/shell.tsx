import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";
import { supportEmail } from "@/lib/public-site";

const link = "inline-flex items-center underline-offset-2 hover:underline phone:min-h-11 phone:min-w-11";

export function PublicShell({ children }: { children: ReactNode }) {
  const email = supportEmail();
  return (
    <div className="flex w-full flex-1 flex-col bg-app">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5">
          <Link href="/" className="inline-flex min-h-11 items-center">
            <Logo />
          </Link>
          <nav aria-label="Sections" className="flex gap-7 text-muted-foreground phone:hidden">
            <Link href="/#how" className={link}>How it works</Link>
            <Link href="/#sample" className={link}>Sample lead</Link>
            <Link href="/#pricing" className={link}>Pricing</Link>
            <Link href="/#faq" className={link}>FAQ</Link>
          </nav>
          <nav aria-label="Account" className="flex gap-2">
            <Button asChild variant="outline">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild>
              <Link href="/register">Register</Link>
            </Button>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12">{children}</main>
      <footer className="mx-auto flex w-full max-w-6xl flex-wrap gap-x-6 gap-y-1 border-t px-4 py-4 text-muted-foreground">
        <Link href="/privacy" className={link}>
          Privacy
        </Link>
        <Link href="/terms" className={link}>
          Terms
        </Link>
        <span className="inline-flex items-center phone:min-h-11">
          {email ? (
            <a href={`mailto:${email}`} className={link}>
              Contact {email}
            </a>
          ) : (
            "Contact address not set yet"
          )}
        </span>
      </footer>
    </div>
  );
}

export function Draft({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-warning/40 px-3 py-2 text-warning-foreground">{children}</p>;
}
