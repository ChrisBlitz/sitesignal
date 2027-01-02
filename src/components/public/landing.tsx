import Link from "next/link";
import { Button } from "@/components/ui/button";
import { SlotMeter } from "@/components/slot-meter";
import { dollars } from "@/lib/billing/summary";
import { FIRST_PERIOD_PRICE_CENTS, GUARANTEED_LEADS, STANDARD_PRICE_CENTS } from "@/lib/billing/plan";
import { Draft, PublicShell } from "./shell";

const STEPS = ["Set territory", "Verify facts", "Get reports", "Reach out"];

const FAQ: [string, string][] = [
  ["Who is it for?", "Commercial cleaning companies that clean offices and medical spaces in Loudoun County, Virginia."],
  ["Do you contact the businesses for me?", "No. You get the lead and do the selling."],
  ["Are leads exclusive?", "No. A lead goes to at most three companies."],
  ["What if a lead is wrong?", "Report it within 14 days. If it is materially wrong it stops counting toward your monthly number."],
  ["How do I cancel?", "From your Billing page at any time. Access continues to the end of the period you paid for."],
];

const label = "font-mono text-[10px] uppercase tracking-wider text-primary";

export function Landing() {
  return (
    <PublicShell>
      <div className="grid items-start gap-10 lg:grid-cols-2">
        <div>
          <p className={label}>Loudoun County, Virginia</p>
          <h1 className="mt-4 text-4xl font-semibold leading-tight phone:text-3xl">
            Find your next cleaning prospect in the permit record.
          </h1>
          <p className="mt-5 max-w-lg text-lead text-muted-foreground">
            We research commercial building permits, identify the business, and check a way to reach it. Two reports
            each month.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/register">Register for {dollars(FIRST_PERIOD_PRICE_CENTS)} first month</Link>
            </Button>
            <Button asChild variant="outline">
              <a href="#sample">See an example lead</a>
            </Button>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Loudoun County only · Office and medical · Up to 3 companies per lead
          </p>
          <div id="how" className="mt-10 rounded-lg border p-5">
            <ol className="flex flex-wrap gap-x-4 gap-y-2 font-semibold">
              {STEPS.map((step, index) => (
                <li key={step}>0{index + 1} {step}</li>
              ))}
            </ol>
            <p className="mt-4 text-muted-foreground">
              A permit is a reason to ask, not a claim that a business needs a cleaner.
            </p>
          </div>
        </div>

        <article id="sample" aria-label="Example lead" className="rounded-lg border p-6">
          <p className="font-semibold uppercase">Lead record</p>
          <p className="mt-2 text-xs text-muted-foreground">Illustration with invented details</p>
          <h2 className="mt-6 text-title font-semibold">Example Family Dentistry</h2>
          <p className="text-muted-foreground">Medical / dental · Ashburn, VA</p>
          <p className="mt-2">100 Sample Plaza, Suite 10</p>
          <div className="mt-5 grid grid-cols-2 gap-3 phone:grid-cols-1">
            <div className="rounded-md border bg-app p-4">
              <p className={label}>Permit record</p>
              <p className="mt-3">Tenant improvement</p>
              <p className="font-mono text-xs text-muted-foreground">Number and issue date</p>
            </div>
            <div className="rounded-md border bg-app p-4">
              <p className={label}>Contact checked</p>
              <p className="mt-3">(571) 555-0148</p>
              <p className="text-xs text-muted-foreground">Confirmed by phone</p>
            </div>
          </div>
          <p className="mt-3 flex justify-between gap-3 rounded-md border border-dashed border-progress px-4 py-3 text-muted-foreground">
            Possible opening window <span className="font-mono text-[10px] uppercase">Estimate</span>
          </p>
          <div className="mt-6 flex items-center justify-between gap-3">
            <p className="font-semibold">Shared with up to 3 companies</p>
            <SlotMeter filled={1} total={3} size="md" label="1 of 3 company spots taken in this example" />
          </div>
        </article>
      </div>

      <div className="mt-12 grid gap-4 lg:grid-cols-2">
        <section id="pricing" aria-labelledby="price" className="rounded-lg border p-5">
          <h2 id="price" className="text-section font-semibold">Price</h2>
          <p className="mt-2 mb-3">
            {dollars(FIRST_PERIOD_PRICE_CENTS)} for the first month, then {dollars(STANDARD_PRICE_CENTS)} a month. No
            long-term commitment.
          </p>
          <Draft>
            Proposed guarantee, not yet approved for publication: at least {GUARANTEED_LEADS} qualified leads in each
            billing period, or that period is refunded in full.
          </Draft>
        </section>
        <section id="faq" aria-labelledby="questions" className="rounded-lg border p-5">
          <h2 id="questions" className="text-section font-semibold">Questions</h2>
          {FAQ.map(([question, answer]) => (
            <details key={question} className="border-b py-2 last:border-b-0">
              <summary className="cursor-pointer font-medium phone:flex phone:min-h-11 phone:items-center">
                {question}
              </summary>
              <p className="mt-1 text-muted-foreground">{answer}</p>
            </details>
          ))}
        </section>
      </div>
    </PublicShell>
  );
}
