import type { Metadata } from "next";
import { LegalPage } from "@/components/public/legal";

// Read at request time, so the switch works without a rebuild.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Terms of service" };

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of service"
      sections={[
        ["The service", "Researched business prospects for commercial cleaning companies, matched by county and specialty. A lead is a reason to make contact, not a promise of work."],
        ["Sharing", "A lead may be sent to up to three companies. You may use your leads to seek your own business. You may not resell or publish them."],
        ["Payment and cancellation", "Billed monthly in advance through Stripe. Cancel at any time from Billing; access continues to the end of the paid period."],
        ["Wrong leads", "Report a lead within 14 days of delivery. A materially wrong lead stops counting toward your monthly number."],
        ["Guarantee", "Proposed and not yet approved: fewer than six counting leads in a billing period refunds that period in full."],
        ["Your contact with businesses", "You are responsible for following the laws that apply to your calls, emails and visits, and for honouring anyone who asks not to be contacted."],
      ]}
    />
  );
}
