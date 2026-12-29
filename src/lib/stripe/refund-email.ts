import { BRAND_NAME } from "@/lib/brand";
import { dollars, periodDays } from "@/lib/billing/summary";
import { formatDay } from "@/lib/dates";
import { mayEmail, type EmailSettings } from "@/lib/resend/rules";
import { sendEmail } from "@/lib/resend/send";

/** A refund that has succeeded and the customer has not been told about. */
export interface RefundNotice {
  refundRowId: string;
  attempt: number;
  amountCents: number;
  startsAt: string;
  endsAt: string;
  email: string | null;
}

export function refundEmail(notice: RefundNotice) {
  const days = periodDays(notice.startsAt, notice.endsAt);
  const subject = `Your ${BRAND_NAME} refund of ${dollars(notice.amountCents)}`;
  const lines = [
    `We delivered fewer than six qualified leads between ${formatDay(days.startsOn)} and ${formatDay(days.lastDay)}, so we have refunded ${dollars(notice.amountCents)} to the card you paid with.`,
    "It usually shows on your statement within 5 to 10 business days.",
    "Your leads stay in your account.",
  ];
  return {
    subject,
    text: lines.join("\n\n"),
    // Nothing here was typed by a person, so there is nothing to escape.
    html: lines.map((line) => `<p>${line}</p>`).join(""),
  };
}

/** Sends what is due. Returns the refunds the email service accepted mail for. */
export async function notifyRefunds(settings: EmailSettings | null, notices: RefundNotice[]) {
  const sent: string[] = [];
  if (!settings) return sent;
  for (const notice of notices) {
    if (!notice.email || !mayEmail(settings, notice.email)) continue;
    const outcome = await sendEmail(
      settings,
      { to: notice.email, ...refundEmail(notice) },
      `refund-${notice.refundRowId}-${notice.attempt}`,
      "guarantee_refund",
    );
    if (outcome.kind === "accepted") sent.push(notice.refundRowId);
    else console.error("Refund email not sent", notice.refundRowId, outcome.error);
  }
  return sent;
}
