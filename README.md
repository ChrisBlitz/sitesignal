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

## Check it

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm exec playwright install chromium   # first time only
pnpm test:e2e
pnpm build
```

## Local database (from milestone 3)

```sh
colima start --vm-type vz --cpu 4 --memory 6
pnpm exec supabase start
```
