import { notFound } from "next/navigation";
import { publicSiteEnabled } from "@/lib/public-site";
import { Draft, PublicShell } from "./shell";

export function LegalPage({ title, sections }: { title: string; sections: [string, string][] }) {
  if (!publicSiteEnabled()) notFound();
  return (
    <PublicShell>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <div className="mt-3">
        <Draft>Draft. A lawyer has not reviewed it, and it must be reviewed before anyone is asked to agree to it.</Draft>
      </div>
      {sections.map(([heading, text]) => (
        <section key={heading}>
          <h2 className="mt-8 text-section font-semibold">{heading}</h2>
          <p className="mt-2">{text}</p>
        </section>
      ))}
    </PublicShell>
  );
}
