# M31: automation and launch readiness

December 30, 2026. **Verdict: ready for internal testing only.**

Not ready for a pilot: there are no qualified leads, data permissions are unconfirmed, and nothing is hosted. "Built" below does not mean "running": no schedule, email or payment is on.

## A. What changed

| Change | Code |
|---|---|
| "Fill empty fields from research": business name, type, who to ask for, cleaning reason, evidence note, published phone and email | `src/lib/research/suggest.ts`, `admin/research/suggestion-panel.tsx` |
| Occupancy status, separate from identity: strongly supported, likely, conflicting, outdated, unknown | `src/lib/research/occupancy.ts` |
| One task list on Admin → Overview, urgent first, each with why, what to do and what it holds up | `src/lib/operations/` |
| Proposed automatic-approval rule, **off**: the work queue says whether it would cover each ready lead | `src/lib/review/auto-approval.ts` |
| Business websites as an optional source, **off** | `src/lib/enrichment/website.ts` |
| County legal and trade names both matched, as one business | `county-accounts.ts`, `grade.ts` |
| Daily subscription check against Stripe, for lost notifications; sends no email | `scripts/pipeline-run.mjs` |
| Watchdog for stale, stuck or failed runs and unconfirmed sends | `scripts/watchdog.mjs`, `.github/workflows/watchdog.yml` |
| Permanent do-not-contact list, as fingerprints | migration `20261230000000` |
| Customers choose a kind of problem when reporting a lead | `leads/[id]/dispute.tsx` |
| Public home, privacy and terms pages, drafts, **off** | `src/app/(public)/`, `src/components/public/` |

**Already in place, not changed:** idempotent collection and research, change flags, retries, matching limits, report delivery retries, frozen delivered leads, and the refusal to qualify a business under another of its recorded names (with an override).

## B. What became automated

| Task | Before | Now | Complete? | Still yours |
|---|---|---|---|---|
| Typing a lead | Six or more fields by hand | One button | Partial | Read it, confirm address and evidence |
| Writing why they may need cleaning | By hand | Written from the permit and listing | Partial | Read and confirm |
| Judging occupancy | By reading sources | A status with reasons | Partial: advisory | Decide |
| Finding what needs you | Visit several screens | One list | Complete | Do the tasks |
| Noticing a dead pipeline | A banner when you looked | A scheduled check that fails loudly | Built, not running | Set it up |
| Noticing a lost Stripe notification | By hand | Daily check | Built, not running | — |

## C. What remains manual

| Task | Why |
|---|---|
| Verify a contact by call or email reply | Intentionally human |
| Confirm address and evidence; approve each lead | Business policy |
| Settle conflicting sources | Intentionally human: the evidence does not decide |
| Approve refunds; decide disputes | Intentionally human and policy |
| Identify a business where nothing lists one | Missing external data |
| Cover another county | Permission |
| Consent-based confirmation by the business itself | Not built: it needs outbound email, which needs your approval |
| Create admin accounts; upload county spreadsheets | Not yet automated |
| Running anything daily; sending reports | Production configuration |

## D. What is switched off

| Feature | To turn on |
|---|---|
| Daily pipeline and watchdog | Hosted database, GitHub secrets, `PIPELINE_ENABLED=true` |
| Outside heartbeat | An outside service and `HEARTBEAT_URL`. Without it, silence in GitHub's scheduler goes unnoticed |
| Alerts | `ALERT_EMAIL`, `ALERT_WEBHOOK_URL` |
| Automatic matching | Switch on Admin → Operations |
| Automatic report delivery | Hosting, Resend, secrets, then the switch on Admin → Reports |
| Website checks | `RESEARCH_WEBSITES=1` |
| Public pages | `PUBLIC_SITE=1`, `SUPPORT_EMAIL`, after legal review |
| Subscription check | Stripe test keys in the pipeline's secrets |
| Live payments | Refused by the code |
| Automatic approval | **No code qualifies by itself.** It needs your approval and new code |

## E. Blockers

**Internal testing:** none. It runs locally.

**Controlled pilot:** real qualified leads; a measured call-to-qualified rate; written permission for the data; a decision on the guarantee; hosting, scheduled runs, backups with a tested restore; a verified email domain; the hosted registration test.

**Paying customers:** all the above; live Stripe (code change and account setup); sales-tax advice; reviewed privacy policy and terms; Overture attribution on anything customer-facing that uses it.

**Public launch:** all the above; enough supply to honour whatever is promised; a support address; a domain.

## F. Automation scorecard

Real Loudoun data, permits issued in the last 180 days, in a throwaway database, website checks on. Matching and delivery have **no real records**; they are covered by tests with invented data only.

| Stage | Total | Done automatically | Needs a person | Failed |
|---|---:|---:|---:|---:|
| Permit collection (rows) | 920 | 920 | 0 | 0 |
| Classification (locations) | 213 | 213 (98 rejected) | 0 | 0 |
| Business identification (locations) | 213 | 29 named | 11 conflicts | 0 |
| Occupancy (locations still in play) | 115 | 6 likely, 0 strong, 3 outdated | 11 conflicting; 95 unknown | 0 |
| Contact discovery (locations) | 213 | 20 with a published phone | 0 | 0 |
| Contact verification | 7 | 0 | 7 | 0 |
| Cleaning explanation (drafts) | 12 | 12 | 12 to read (11 carry a caution) | 0 |
| Qualification | 0 | 0 | 0 ready to approve | 0 |
| Matching | 0 real | — | — | — |
| Report generation | 0 real | — | — | — |
| Report delivery | 0 real | — | — | — |

- A full run took about 9.5 minutes, mostly downloads and websites. A repeat wrote nothing new.
- **Human tasks: 18 per 213 locations, 8.5 per 100** (7 calls, 11 identity decisions). By the same count before M31 it was 19, or 8.9. Automation did not reduce the number of tasks; it reduces typing inside each one.
- Identity review 11. Occupancy review: the same 11, plus confirming any lead. Contact verification 7. Qualification review 0. Reports needing intervention 0.
- Time per task: **not measured**. Owner workload, **an estimate** at 15 minutes a task: about an hour a month. It is low because supply is low, not because the work is done.
- Accuracy of any automatic result: not measured. No person has checked one.

## G. Lead supply

| Locations (of 213) | M30 | M31 |
|---|---:|---:|
| Business named | 29 | 29 |
| Identity supported | 13 | 14 |
| Occupancy supported (M30's definition) | 11 | 11 |
| Published phone | 20 | 20 |
| Worth a call | 7 | 7 |
| Conflicting | 12 | 11 |
| Qualified | 0 | **0** |

The website check read 250 sites (the run's limit, suite matches first) and found 17 that state the permit's address, 11 with a phone and 8 with an email. It added one identity-supported location and no call. Of the 7 worth a call, only 1 has occupancy that is likely or better. **The six-lead guarantee is not supported by evidence.** No county was added.

## H. Costs and external dependencies

Nothing was bought or activated. Prices are **from memory, not checked**.

| Need | Notes | About per month |
|---|---|---|
| Vercel Pro | Free plan is non-commercial | $20 |
| Supabase Pro | Free plan pauses and has no backups | $25 |
| Resend | Free tier likely enough; needs a domain | $0 |
| Domain | | $1–2 |
| Stripe | Per charge | about 3% + 30¢ |
| GitHub Actions | Well within free minutes | $0 |
| Heartbeat service | Free tiers exist | $0 |

Secrets: see `.env.example`. Permissions: see [source-permissions.md](source-permissions.md).

**Deployment checklist, each step needing your approval:** create hosted Supabase and apply migrations; set its auth settings and email templates (README); run the registration test; create the Vercel project and variables; store `pnpm email:secrets`; verify the email domain; add Stripe and Resend webhooks; add GitHub secrets and `PIPELINE_ENABLED`; confirm a scheduled run and the watchdog; restore a backup once; send one report to yourself; only then turn delivery on.

## Security, privacy and deletion

- Row-level security on every table, checked by database tests, which caught a missing ended-session rule on the new table before commit.
- Webhooks and jobs require signatures; the web app holds no privileged database key. The pipeline scripts do.
- Website checks refuse private and local addresses, re-check every redirect, cap page size and obey robots.txt. A host that changes its DNS answer between the check and the fetch is not defended against; it runs as a script, not in the web app.
- Not present: app-level rate limiting beyond Supabase's sign-in limits, a full content security policy, configured backups, an independent security review.
- **Accounts:** there is no self-service deletion. **Erasing a contact** removes the value from research; a do-not-contact fingerprint stays (a phone number's fingerprint could be guessed by trying numbers, so treat the list as personal data). **Delivered reports** keep what was sent. **Merged** records stay, and can be separated. **Corrected** leads don't rewrite delivered copies.
- No outreach exists. Anything added later must call `is_suppressed` before every send.

## Billing

No billing rule changed. The lifecycle is covered by automated tests against a stand-in Stripe. It was last run against Stripe's test mode in M17 and M18, and **not again in M31**.

## Test results

Run on the finished code, on this Mac, with throwaway databases.

| Check | Result |
|---|---|
| Typecheck, lint, production build | Pass |
| Unit tests | 541 passed |
| Database tests (pgTAP) | Pass |
| Integration tests | 1222 passed |
| Browser tests, including the pipeline from county service to customer report | 153 passed with two workers |
| Accessibility sweep | Three findings, all on the new public pages; fixed, then rechecked with a focused test, not a second full sweep |
| Watchdog script | Run once against a healthy test database. Its failure and webhook paths were not run; the rules behind them have unit tests |
| Daily subscription check | Only seen skipping because billing was not configured. **Not run against Stripe or a stand-in** |

The first full browser run, at default parallelism and a machine load above 11, had three 5-second timeouts (and 9 tests that did not run as a result). All passed in the two-worker rerun.

## Decisions for you

1. The six-lead guarantee: keep, change or drop before selling.
2. Whether to ask Loudoun, CMS and Fairfax in writing.
3. Website checks: use them, or leave them off (recommended: off, little gain and unread terms).
4. Automatic approval: recommended to stay off until real leads show how often the evidence is wrong.
