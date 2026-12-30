import type { Metadata } from "next";
import { LegalPage } from "@/components/public/legal";

// Read at request time, so the switch works without a rebuild.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Privacy policy" };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      sections={[
        ["What we hold about customers", "Your name, email address, company details, service areas, the leads sent to you, what you record about them, and your billing history. Card details are held by Stripe, not by us."],
        ["What we hold about prospects", "Business names, addresses, permit details and business contact details, from public records, published listings and our own calls and emails. We do not sell home addresses or personal contact details."],
        ["Who processes it", "Supabase (database and sign-in), Vercel (hosting), Stripe (payments) and Resend (email)."],
        ["Keeping and deleting", "Reports already delivered are kept as they were sent, for billing and the guarantee. A contact can be erased from our research, and a do-not-contact request is kept as a one-way fingerprint so it is still honoured."],
        ["Your requests", "Write to the contact address below to see, correct or delete your information, or, if you are a listed business, to be removed and not contacted."],
      ]}
    />
  );
}
