# SiteSignal

Permit-based sales leads for commercial cleaning companies.

Requirements, in order of priority: `handoff.md`, `SPEC.md`, `CLAUDE.md`. Visual reference: `mainDesign/`.

## Status

M1 to M15 are complete. M16 is built and awaiting approval. Details: "Milestone status" in `handoff.md`.

## Report email

Sending is off until `RESEND_API_KEY`, `EMAIL_FROM` and `REPORT_SENDING_SECRET` are set (see `.env.example`), and
`pnpm email:secrets` has stored the secrets in the database. Outside production, only
addresses in `EMAIL_ALLOW_LIST` are emailed, so a development copy can't write to a customer by accident.

To hear about bounces and deliveries, add a webhook in Resend pointing at `/api/webhooks/resend` for the
`email.*` events, put its signing secret in `RESEND_WEBHOOK_SECRET`, and run `pnpm email:secrets` again. Without it,
sending still works and reports show as Accepted, but an unconfirmed send can only be retried or marked not sent.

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

## Check it

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm exec playwright install chromium   # first time only
pnpm test:e2e
pnpm build
pnpm test:isolated                             # database, integration and browser tests
```

`pnpm test:isolated` is the full run. It builds a second local database from the migrations, tests against it and
removes it, so yours is neither read nor changed. `pnpm test:e2e` and `pnpm test:integration` on their own use your
local database and leave retired test records in it. The one test that changes database permissions is skipped
there and runs only in the isolated database.

## Local database

```sh
colima start --vm-type vz --cpu 4 --memory 6   # Docker
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"
pnpm db:start                                  # first run downloads images
pnpm exec supabase status                      # keys for .env.local
pnpm db:reset                                  # rebuild from migrations
pnpm db:types                                  # after any schema change
pnpm test:db                                   # database security checks
pnpm test:integration                          # access rules through the real API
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
