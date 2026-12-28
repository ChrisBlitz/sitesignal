# SiteSignal

Permit-based sales leads for commercial cleaning companies.

Requirements, in order of priority: `handoff.md`, `SPEC.md`, `CLAUDE.md`. Visual reference: `mainDesign/`.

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
```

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

Create an internal admin (prints a one-time link to choose a password):

```sh
pnpm admin:create you@example.com "Your Name"
```

## Before the first production deploy

Settings in `supabase/config.jsonc` apply to the local stack only. The hosted project needs the same ones set in
its dashboard: email confirmation on, secure password change on, 10-character minimum password, the site URL,
and the two templates in `supabase/templates/`.
