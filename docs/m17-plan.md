# M17 plan: billing and subscriptions

Status: **approved on December 28, 2026, with all ten recommendations, built and closed.** The test-mode run against Stripe passed on December 28,
2026. It is **not approved for live payments** (`handoff.md`). One change from the plan: the open Checkout is not recorded in the
database; Stripe holds it, and the app reuses it.

## Goal

A company pays $99 for its first month and $150 a month after that, can cancel, and gets service only while it has
paid for it. Test mode only.

**In:** Stripe Checkout, the billing portal, the webhook, the Billing screen, subscription states, billing periods.
**Out:** judging the guarantee and sending refunds (M18), live keys, production deployment, any second price or plan.

## Payment provider

| Piece | Plan |
|---|---|
| Library | The official `stripe` package (approved stack). API version pinned to the one that package ships with |
| Sign-up | Stripe's hosted Checkout page, one $150 monthly price. Card details never touch the app |
| $99 first month | A coupon for $51 off, used once, added by the server only for an eligible company. Checkout can't create a subscription schedule, so a coupon is the simpler route. Stripe doesn't say which it recommends |
| Changes afterwards | Stripe's billing portal: change card, see invoices, cancel at period end, undo a cancellation. Plan switching and immediate cancellation off |
| Webhook | `/api/webhooks/stripe`, signature checked on the raw request body |

The first invoice will read $150 less $51. The amount charged is $99, so a full first-month refund stays possible.

### Recording what Stripe says

- A notification is only a prompt. The app asks Stripe for the current subscription or invoice and records that, so
  late, repeated or out-of-order notifications can't move a company backwards.
- Each event id is stored once.
- Events used: `checkout.session.completed`; `customer.subscription.created`, `.updated`, `.deleted`;
  `invoice.created`, `.paid`, `.payment_failed`, `.payment_action_required`, `.voided`; `charge.refunded`;
  `charge.dispute.created`.
- An admin gets a **Refresh from Stripe** button per company, for a notification that never arrived. No scheduled
  job is added.
- The app holds no Supabase server key. The database accepts billing records only with a proof made from a new app
  secret, as report sending does (decision 6).

### Preventing a double subscription

One open Checkout per company, recorded in the database and reused; an idempotency key on every request to Stripe; no
new Checkout while a subscription exists. If a second one still appears, it is flagged to an admin. The app doesn't
move money by itself.

## Subscription lifecycle

| Stripe | The customer sees | New leads and reports | Delivered leads |
|---|---|---|---|
| No subscription, or first payment not completed | No subscription | No | Kept |
| `active` | Subscription active | Yes | Kept |
| Renewal unpaid, days 1 to 7 | Payment overdue | Yes | Kept |
| Renewal unpaid after day 7 | Subscription paused | No | Kept |
| Cancellation scheduled | Active, with the end date | Yes, to the end of the paid period | Kept |
| Ended | No subscription | No | Kept |

- Stripe retries a failed card. Its default is up to 8 tries in 2 weeks.
- Paying while paused restores service for the rest of that period.
- An invoice still unpaid when its period ends is voided (already decided). Voiding can't be undone.
- Coming back after it ends is a new Checkout at $150, with a new period start.

## Access enforcement

The database already refuses assigning, preparing and sending for a company without access, and rechecks on retry.
What changes is where access comes from:

- **Today:** a status field that would stay "active" for ever if notifications stopped.
- **Planned:** worked out from billing periods. A paid period covering now means active. The newest period unpaid and
  under 7 days old means overdue. Anything else means no service.

Customers can read their own billing history and nothing else. No signed-in user can write a subscription, a period
or a payment.

## Billing periods and the guarantee

New table `billing_periods`, one row per invoice: company, exact start and end, plan price, amount charged, paid at,
invoice and payment references, status. M18 refunds against these rows, at most once each.

- The count stays as approved: qualified leads delivered inside the period, across all reports, less leads found
  incorrect and that company's confirmed disputes.
- Report dates stay on day 14 and two days before the period ends.
- Overview, Reports, Matching and the report screens move from the calculated anniversary to these rows.
- A period's price is what was actually charged, $99 or $150. A charge of any other amount is flagged for an admin
  and never partly refunded.
- Credits, proration and plan changes stay off, so no invoice can be discounted outside the first month.
- A refund made by hand in Stripe is recorded, so M18 can't pay it a second time.

## Screens

- **Billing** (design page 7): subscription, price, next billing date, card brand and last four digits, history, the
  guarantee explained. The refunds table appears with M18.
- **Subscribe**, for a company that has finished setup. The design has no screen for this; it would use the Billing
  layout.
- Admin customer page: subscription state, periods, Refresh from Stripe, and flags.

## Database

New migrations only. Add `billing_periods`, `stripe_events` and the Stripe identifiers; replace how access and the
current period are worked out. Existing subscription rows exist only in tests (the local database has no companies).

## Testing

- Automated tests use a local stand-in for Stripe, as for email: bad signature, repeated and out-of-order events,
  double click on Subscribe, failed payment, the grace days, cancel, resubscribe at $150, month-end and daylight
  saving boundaries, another company's records.
- A manual run in Stripe test mode with test clocks, once you have keys.

**Not settled by Stripe's documentation, to check in test mode before relying on it:** whether voiding an invoice
changes the subscription's status by itself; which fields the portal sets on cancel; whether test clocks work with
Checkout; whether Stripe's own one-subscription-per-customer setting is available.

## Needed from you

A Stripe account in test mode. Put the test secret key and webhook secret in `.env.local` yourself; don't paste them
into chat. I can build against the stand-in without them, but M17 isn't proven until the test-mode run passes.

## Decisions for you

| # | Question | Recommendation |
|---|---|---|
| 1 | Where does a billing period start and end? | **At Stripe's exact times**, so a period is what was charged. Today's rule uses New York calendar days, which can differ from Stripe by a day around midnight and at month end |
| 2 | How long is the grace period after a failed renewal? | **7 days.** The first report is due on day 14, so normally nothing is sent during it |
| 3 | Unpaid when the period ends: what happens to the subscription? | **Void the invoice and cancel.** Otherwise Stripe keeps raising invoices |
| 4 | Who still gets the $99 price? | **Any company that has never paid a period.** A declined first card doesn't use it up |
| 5 | A paying company is blocked: what about billing? | **Stop renewal automatically.** Whether the current period is refunded is decided with M18. The other choice is to keep charging |
| 6 | How may the webhook write to the database? | **A database function open to visitors that demands the app's proof**, after the app has checked Stripe's signature. The other choice is giving the app the Supabase server key, which today's rule forbids |
| 7 | Can a waitlisted company subscribe? | **No**, nor one that hasn't finished setup |
| 8 | Sales tax | **Collect none in M17.** Ask an accountant before going live |
| 9 | A card dispute (chargeback) | **Flag it to an admin**, who can block. Nothing automatic |
| 10 | May real charges start before M18? | **No.** The app already promises a refund below six, and nothing pays it yet |

## Order of work

1. Database and access rules, with tests.
2. Checkout, webhook and the stand-in.
3. Billing and admin screens, portal.
4. Test-mode run, documentation, then stop for your approval.
