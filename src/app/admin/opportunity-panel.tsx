import { EXCLUSIONS, PERMIT_CLASSES } from "@/lib/permits/classify";
import type { Opportunity } from "@/lib/permits/opportunity";

const CONFIDENCE = { high: "High", medium: "Medium", low: "Low" } as const;

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="text-xs text-muted-on-tint">{title}</h3>
      <ul className="list-disc pl-5">
        {items.map((item) => (
          <li key={item} className="wrap-break-word">
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Why a permit is classed as it is. For admins; no customer sees it. */
export function OpportunityPanel({ opportunity }: { opportunity: Opportunity }) {
  const { exclusion, score, confidence } = opportunity;
  return (
    <section aria-labelledby="opportunity">
      <h2 id="opportunity" className="mb-2 text-section font-semibold">
        Opportunity estimate
      </h2>
      <div className="grid gap-3 rounded-lg border p-4">
        <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="font-medium">
            {PERMIT_CLASSES[opportunity.class]}
            {exclusion ? `: ${EXCLUSIONS[exclusion]}` : ""}
          </span>
          {score === null ? null : <span>Score {score} of 100</span>}
          <span className="text-muted-foreground">{CONFIDENCE[confidence]} confidence</span>
        </p>
        <p className="wrap-break-word">{opportunity.fact}</p>
        <p className="text-muted-foreground">Assumption: {opportunity.assumption}</p>
        <List
          title="Score"
          items={
            score === null
              ? []
              : opportunity.signals.map((s) => `${s.label} (${s.points > 0 ? "+" : "−"}${Math.abs(s.points)})`)
          }
        />
        <List title="Against" items={opportunity.against} />
        <List title="Missing" items={opportunity.missing} />
        {opportunity.countyChanged ? (
          <p className="text-warning-foreground">
            The county has a newer version of this permit that hasn&apos;t been reviewed.
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Worked out from the permit&apos;s wording. It doesn&apos;t qualify the lead or verify anything.
        </p>
      </div>
    </section>
  );
}
