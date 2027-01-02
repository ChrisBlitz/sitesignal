import { notFound } from "next/navigation";
import { publicSiteEnabled } from "@/lib/public-site";
import { Draft, PublicShell } from "./shell";

const anchor = (index: number) => `section-${index + 1}`;
const number = (index: number) => String(index + 1).padStart(2, "0");

export function LegalPage({ title, sections }: { title: string; sections: [string, string][] }) {
  if (!publicSiteEnabled()) notFound();
  return (
    <PublicShell>
      <p className="font-mono text-[11px] uppercase tracking-[0.13em] text-primary">SiteSignal / Legal</p>
      <h1 className="mt-1 mb-3 text-3xl font-semibold">{title}</h1>
      <Draft>Draft. A lawyer has not reviewed it, and it must be reviewed before anyone is asked to agree to it.</Draft>
      <div className="mt-8 grid gap-10 md:grid-cols-[200px_1fr]">
        <nav aria-label="Contents" className="grid content-start gap-1 text-muted-foreground phone:hidden">
          {sections.map(([heading], index) => (
            <a key={heading} href={`#${anchor(index)}`} className="hover:text-primary">
              {number(index)} {heading}
            </a>
          ))}
        </nav>
        <div>
          {sections.map(([heading, text], index) => (
            <section key={heading} id={anchor(index)} className="border-b py-5 first:pt-0">
              <h2 className="text-section font-semibold">{heading}</h2>
              <p className="mt-2 text-muted-foreground">{text}</p>
            </section>
          ))}
        </div>
      </div>
    </PublicShell>
  );
}
