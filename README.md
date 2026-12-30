# SiteSignal

Permit-based sales leads for commercial cleaning companies.

Requirements, in order of priority: `handoff.md`, `SPEC.md`, `CLAUDE.md`. Visual reference: `mainDesign/`.

## Status

M1 to M16 are complete. M17 is built and awaiting approval. Details: "Milestone status" in `handoff.md`.

## Billing

Test mode only: a live key is refused. Going live needs its own approval.

1. Put a Stripe **test** secret key in `.env.local` as `STRIPE_SECRET_KEY`, and any random text of 32 characters or
   more as `BILLING_SECRET`.
2. `pnpm stripe:setup` once, and copy the three ids it prints into `.env.local`.
3. `pnpm email:secrets` to store `BILLING_SECRET` in the database.
4. Point a webhook at `/api/webhooks/stripe` (locally: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`)
   and put its signing secret in `STRIPE_WEBHOOK_SECRET`. Events: `checkout.session.completed`,
   `customer.subscription.created`, `.updated`, `.deleted`, `invoice.created`, `.paid`, `.payment_failed`,
   `.payment_action_required`, `.voided`, `charge.refunded`, `charge.dispute.created`, `.closed`,
   `refund.created`, `.updated`, `.failed`.
5. In the Stripe dashboard:
   - Billing, Revenue recovery: **leave a subscription past due** when retries run out. A new Stripe account may
     cancel it instead, which can leave the unpaid invoice open and payable after its period has ended.
   - Payment methods: offer **cards only**. Bank debits and other delayed methods leave an invoice unpaid for days.
   - Business name, and time zone Eastern, so Stripe's pages match the app.

Without all of these, the Billing screen says subscribing isn't open. `pnpm subscription:set` still gives a local
company a subscription with no Stripe.

### Guarantee refunds

Admin, Billing lists every paid period that ended with fewer than six counting leads. An admin approves each refund;
the app sends it to the card that paid and records what Stripe says. A disputed, partly refunded or undercharged
period is held, and is closed by hand with a reason and a reference. Refund emails need report email to be set up
(below). Refunding needs enough balance in Stripe: without it a refund stays pending, and fails after 45 days.

## Report email

Sending is off until `RESEND_API_KEY`, `EMAIL_FROM` and `REPORT_SENDING_SECRET` are set (see `.env.example`), and
`pnpm email:secrets` has stored the secrets in the database. Outside production, only
addresses in `EMAIL_ALLOW_LIST` are emailed, so a development copy can't write to a customer by accident.

To hear about bounces and deliveries, add a webhook in Resend pointing at `/api/webhooks/resend` for the
`email.*` events, put its signing secret in `RESEND_WEBHOOK_SECRET`, and run `pnpm email:secrets` again. Without it,
sending still works and reports show as Accepted, but an unconfirmed send can only be retried or marked not sent.

Reports can also be sent on schedule. `vercel.json` calls `/api/cron/reports`, which needs `CRON_SECRET` and does
nothing until an admin turns delivery on under Reports. To run it once by hand against a local server:
`curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/reports`.
Set `ALERT_EMAIL` to be told when a run needs a look. `HEARTBEAT_URL`, if set, is pinged after each run so an
outside watcher can notice that runs have stopped.

Pilot readiness, hosting needs and what is still open: `docs/m25-pilot-readiness.md`. Lead supply from the county's
reports: `docs/m26-lead-supply-analysis.md`, reproduced with `node scripts/supply-report.mjs <folder of .xlsx>`.

Tests use a stand-in mail server on this machine and never contact Resend.

## Run it

Needs Node 24 (see `.node-version`) and pnpm.

```sh
pnpm install
cp .env.example .env.local
pnpm dev            # http://localhost:3000
```

## Design reference

With `pnpm dev` running, open `/design`, `/design/customer` and `/design/admin`. These pages hold fictional
sample data and return 404 in production builds unless `ENABLE_DESIGN_REFERENCE=1` is set for a test run.

## Verifying candidates

Admin > Verification records what a real person confirmed about each candidate. Add permits by number. The app
contacts nobody. `node scripts/verification-sample.mjs <permits.json> <research.json> <out.md>` rebuilds the M27
sample from private research files; keep its output out of the repository.

## Research businesses

```sh
pnpm research:run        # after importing permits; a few minutes at most
```

It downloads Overture Maps places, the NPPES registry and Loudoun County’s business account lists, keeps the listings at your permits' addresses and lists
likely businesses under Admin > Auto research. It needs an internet connection and no keys beyond `.env.local`. It
proposes businesses only: nothing is confirmed, verified or qualified, and nobody is contacted. Results and limits:
`docs/m28-results.md`.

## Run the pipeline

```sh
pnpm pipeline:run        # collect, research, check, match; safe to run again
```

It reads the county's public map service, then researches as above. It verifies no contact, qualifies no lead and
contacts nobody. Admin > Operations shows what it did and what is left for you.

Admin > Overview lists what is waiting for you. `pnpm watchdog` says whether runs are healthy. Optional switches,
all off: `RESEARCH_WEBSITES=1`, `PUBLIC_SITE=1`, `ALERT_WEBHOOK_URL` (see `.env.example` and
`docs/m31-launch-readiness.md`).

**To run it daily without you** (not set up yet):

1. Host the database and apply the migrations.
2. In the GitHub repository, add the secrets `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (and, optionally,
   `PIPELINE_HEARTBEAT_URL`), then the variable `PIPELINE_ENABLED` = `true`.
3. `.github/workflows/pipeline.yml` then runs it at 10:30 UTC. GitHub emails you when a run fails.

Reports keep their own schedule (`vercel.json`). Automatic matching and automatic delivery are both off until you
turn them on in the app. Stop the pipeline by deleting the variable.

## Check it

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm exec playwright install chromium   # first time only
pnpm build
pnpm test:isolated                             # database, integration and browser tests
```

`pnpm test:isolated` is the full run. It builds a second local database from the migrations, tests against it and
removes it, so yours is neither read nor changed. `pnpm test:e2e` and `pnpm test:integration` refuse to run on their
own: what they write includes history that can't be deleted.

## Local database

```sh
colima start --vm-type vz --cpu 4 --memory 6   # Docker
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"
pnpm db:start                                  # first run downloads images
pnpm exec supabase status                      # keys for .env.local
pnpm db:reset                                  # rebuild from migrations
pnpm db:types                                  # after any schema change
pnpm test:db                                   # database security checks
pnpm db:stop && colima stop                    # when you're done
```

Email never leaves your machine locally: read it at http://127.0.0.1:54324. Database browser: http://127.0.0.1:54323.

Passwords set before an email address is confirmed are discarded, including ones passed to the admin API's
`createUser`. Email addresses cannot be changed, by users or through the admin API, until the app has a feature for it.

Create an internal admin (prints a one-time link to choose a password):

```sh
pnpm admin:create you@example.com "Your Name"
```

To try matching locally, give a company a subscription (payments don't exist yet; this refuses any database that
isn't local):

```sh
pnpm subscription:set owner@example.com active    # or past_due, canceled, none
```

## Before the first production deploy

If the database being upgraded already holds companies from before M10, run this first and keep the result. The
upgrade drops the column and it can't be recovered.

```sql
select id, name, status from public.companies where status <> 'paused';
```

A new, empty project needs nothing.

Settings in `supabase/config.jsonc` apply to the local stack only. The hosted project needs the same ones set in
its dashboard: email confirmation on, anonymous and phone sign-ins off, secure password change on, 10-character
minimum password, 10-digit email OTP, the site URL, and the two templates in `supabase/templates/`.

The registration protection is a trigger on the auth service's user table. After the hosted setup, and after any
auth upgrade, check it by hand against that project: sign up with an address through the API, confirm from the
inbox, and confirm that the first password no longer works.
