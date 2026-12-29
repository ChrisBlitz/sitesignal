# M18 plan: guarantee refunds

Status: **approved on December 28, 2026, with all seven recommendations, and built.** Closed by the owner the same day. One
addition: a refund owed to a company that no longer exists is held.

## Goal

A paid billing period with fewer than six counting leads gets one refund of its full plan price ($99 or $150) to the
card that paid. Never part of it, never twice. An admin approves each one. Test mode only.

## What is already decided

| Rule | From |
|---|---|
| Each period is judged on its own, on the leads delivered inside it, less incorrect leads and that company's confirmed disputes | handoff 3, 8 |
| A short period is decided when it ends. A met one waits for open dispute windows and pending disputes | Owner, M9 audit |
| A lead marked incorrect up to 90 days after a period ends recalculates it | Owner |
| Cash to the card. No credits, carry-forward or partial refunds | handoff A |
| Cancelling doesn't remove the guarantee for a paid period | Owner |
| An unpaid period is voided, so nothing is refunded | Owner, M17 |

No "waive" step is needed: M17 already voids an unpaid invoice.

## How it works

1. **Due list, worked out live.** The database lists every paid, ended, unrefunded period with fewer than six counting
   leads. Nothing is scheduled, and a late correction puts a period on the list by itself.
2. **Approve.** In one locked transaction the database counts again, checks the rules and writes one
   `guarantee_refunds` row (unique on the billing period).
3. **Send.** The app looks in Stripe for a refund already made for that period, then creates one on the period's
   payment with an idempotency key and the period's id attached. Looking first matters: Stripe may forget the key
   after 24 hours.
4. **Record.** The result is written with the same app proof as other billing records. A notification is only a
   prompt: the app reads the refund from Stripe.
5. **States:** approved, pending, succeeded, failed. A send with no answer stays "approved" and can be retried safely.

A period is held for review, with no refund button, when its payment is disputed, part of it was already refunded by
hand, or the amount charged is below the plan price. One already refunded in full by hand is marked done.

## Screens

- **Admin Billing** (the menu item that leads nowhere today): each company's plan, leads this period, payment status,
  next invoice; refunds due, held and waiting; the refund log; open billing flags.
- **Customer Billing:** a refunds table (period, leads delivered, amount, status, date).

Both follow the design where it covers them. Anything it doesn't show is reported.

## Changes

- **Database (new migration only):** `guarantee_refunds`, its audit events, the counting and approval functions, with
  row-level security. Customers read their own refunds; no signed-in user can write one.
- **A fix to M17's recording.** It keeps the highest refunded amount ever seen, so a refund that later fails would
  still show as refunded. M18 takes the status from the refund itself.
- **Stripe notifications:** add `refund.created`, `refund.updated`, `refund.failed`. README updated.
- No new dependencies.

## Security

- Only an admin can approve, checked in the app and in the database.
- The amount and the payment come from the database and Stripe, never from the browser.
- Live keys stay refused.

## Stripe behaviour relied on

From Stripe's documentation, read on December 28, 2026:

- A refund can't exceed what was charged.
- A card refund can fail after it is created; the money returns to the Stripe balance.
  ([refunds](https://docs.stripe.com/refunds))
- With too little Stripe balance a card refund waits, and fails after 45 days.
- Stripe's processing fees are not returned. Customers see the money in about 5 to 10 business days.
- Idempotency keys may be removed after 24 hours. ([idempotency](https://docs.stripe.com/api/idempotent_requests))
- Refunding the payment directly is supported; a credit note is not stated to be required.

## Testing

- Unit and database: 5 leads, 6 leads, 3 + 3, first month ($99), two short periods, unpaid, cancelled, pending
  dispute, incorrect on day 90 and 91, approve twice and at once.
- Integration with the Stripe stand-in: lost answer, repeated notification, failed refund, manual refund.
- Stripe test mode: a real refund, and Stripe's test cards for a pending and a failing refund.
- Browser tests and screenshots at 1440, 768 and 390.

## Decisions needed

| # | Question | Recommendation |
|---|---|---|
| 1 | A blocked company's paid period ends short. Refund? | **Yes.** They paid, and blocking stops their reports |
| 2 | A customer narrows areas or specialties mid-period and ends short. Refund? | **Yes.** The guarantee has no such condition today. Revisit if it is abused |
| 3 | What does the 90-day limit restrict? | An admin can mark a lead incorrect at any time, but after 90 days it **no longer changes refunds** |
| 4 | Can an admin refuse a refund that is due? | **No.** Only held periods can be closed by hand, with a written reason and reference |
| 5 | A refund fails. What then? | **No automatic retry.** The admin retries, or records how it was paid another way, with a reference |
| 6 | Tell the customer by email? | **Yes,** one short email when the refund succeeds. No real email can be sent until Resend is set up |
| 7 | Does finishing M18 allow live payments? | **No.** Going live stays a separate approval, with the Stripe dashboard changes, tax advice and hosting |

## Not in M18

Automatic approval, partial refunds, credits, sales tax, deployment, live payments.

## Risk

Lead supply is still unproven (`handoff.md`). Every period that ends short is refunded in full, and Stripe keeps its
fee.
