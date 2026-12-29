"use client";

import { DecisionDialog } from "@/components/decision-dialog";
import { Button } from "@/components/ui/button";
import { approveRefund, retryRefund, sendApprovedRefund, settleRefund } from "./actions";

export function ApproveButton({
  periodId,
  company,
  amount,
  period,
}: {
  periodId: string;
  company: string;
  amount: string;
  period: string;
}) {
  return (
    <DecisionDialog
      trigger={<Button aria-label={`Approve refund for ${company}, ${period}`}>Approve refund</Button>}
      title={`Refund ${amount} to ${company}?`}
      description={`For ${period}. The full plan price goes back to the card that paid. It can't be undone.`}
      confirmLabel="Refund"
      action={() => approveRefund(periodId)}
    />
  );
}

export function SendButton({ refundId, company }: { refundId: string; company: string }) {
  return (
    <DecisionDialog
      trigger={<Button aria-label={`Send the refund to ${company}`}>Send now</Button>}
      title={`Send the refund to ${company}?`}
      description="Stripe is checked first, so this can't make a second refund."
      confirmLabel="Send"
      action={() => sendApprovedRefund(refundId)}
    />
  );
}

export function RetryButton({ refundId, company }: { refundId: string; company: string }) {
  return (
    <DecisionDialog
      trigger={<Button aria-label={`Try the refund to ${company} again`}>Try again</Button>}
      title={`Try the refund to ${company} again?`}
      description="The last try failed. This asks Stripe to refund the same card again."
      confirmLabel="Try again"
      action={() => retryRefund(refundId)}
    />
  );
}

export function SettleButton({
  periodId,
  company,
  period,
}: {
  periodId: string;
  company: string;
  period: string;
}) {
  return (
    <DecisionDialog
      trigger={
        <Button variant="outline" aria-label={`Close by hand for ${company}, ${period}`}>
          Close by hand
        </Button>
      }
      title={`Close the refund for ${company} by hand?`}
      description={`For ${period}. The app sends nothing. Use this only once the customer has been paid another way, or nothing is owed.`}
      confirmLabel="Close"
      fields={[
        { name: "note", label: "How it was settled", type: "textarea" },
        { name: "reference", label: "Reference", type: "text" },
      ]}
      action={(values) => settleRefund(periodId, values)}
    />
  );
}
