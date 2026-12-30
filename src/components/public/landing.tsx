import { BRAND_NAME } from "@/lib/brand";
import { dollars } from "@/lib/billing/summary";
import { FIRST_PERIOD_PRICE_CENTS, GUARANTEED_LEADS, STANDARD_PRICE_CENTS } from "@/lib/billing/plan";
import { Draft, PublicShell } from "./shell";

const h2 = "mt-10 text-section font-semibold";

const FAQ: [string, string][] = [
  ["Who is it for?", "Commercial cleaning companies that clean offices and medical spaces in Loudoun County, Virginia."],
  ["Do you contact the businesses for me?", "No. You get the lead and do the selling. We send nothing to the businesses on your behalf."],
  ["Does a lead mean the business wants a cleaner?", "No. A permit and a new or changed space are reasons to ask. We don't claim anyone is looking."],
  ["How do you check a contact?", "A qualified lead has a phone confirmed by a call, or an email confirmed by a reply from a person."],
  ["Are leads exclusive?", "No. A lead goes to at most three companies."],
  ["What if a lead is wrong?", "Report it within 14 days of getting it. If it is materially wrong it stops counting toward your monthly number."],
  ["Which areas do you cover?", "Loudoun County only. Companies elsewhere can join a waitlist for their county."],
  ["How do I cancel?", "From your Billing page at any time. Access continues to the end of the period you paid for."],
];

export function Landing() {
  return (
    <PublicShell>
      <h1 className="text-2xl font-semibold">Cleaning prospects from commercial building permits</h1>
      <p className="mt-3 max-w-2xl">
        {BRAND_NAME} reads Loudoun County&apos;s commercial building permits, works out which business is at the space,
        checks a way to reach it, and sends you the ones that match your service area and specialty.
      </p>

      <h2 className={h2}>How it works</h2>
      <ol className="mt-2 grid list-decimal gap-1 pl-5">
        <li>Tell us your service area and whether you clean offices, medical spaces or both.</li>
        <li>We research permits and qualify leads. A person approves every one.</li>
        <li>You get two reports a month, and the same leads in your account.</li>
        <li>You contact the businesses and record what happened.</li>
      </ol>

      <h2 className={h2}>What a lead contains</h2>
      <p className="mt-2 text-muted-foreground">An illustration with invented details.</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border p-4">
        {[
          ["Business", "Example Family Dentistry (dental office)"],
          ["Address", "100 Sample Plaza, Suite 10, Ashburn"],
          ["Permit", "Tenant improvement, with its number and issue date"],
          ["Why ask", "The space has just been fitted out. This is a reason to ask, not a known need."],
          ["Ask for", "Practice manager"],
          ["Contact", "A phone confirmed by a call, with the date"],
        ].map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="wrap-break-word">{value}</dd>
          </div>
        ))}
      </dl>

      <h2 className={h2}>Price</h2>
      <p className="mt-2">
        {dollars(FIRST_PERIOD_PRICE_CENTS)} for the first month, then {dollars(STANDARD_PRICE_CENTS)} a month. No
        long-term commitment.
      </p>
      <div className="mt-2">
        <Draft>
          Proposed guarantee, not yet approved for publication: at least {GUARANTEED_LEADS} qualified leads in each
          billing period, or that period is refunded in full.
        </Draft>
      </div>

      <h2 className={h2}>Questions</h2>
      <dl className="mt-2 grid gap-4">
        {FAQ.map(([question, answer]) => (
          <div key={question}>
            <dt className="font-medium">{question}</dt>
            <dd className="text-muted-foreground">{answer}</dd>
          </div>
        ))}
      </dl>
    </PublicShell>
  );
}
