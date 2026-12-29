# M25: real-data validation and pilot readiness

December 29, 2026. Counts only; no real business is named in this repository.

**Verdict: not ready for a pilot.** The software passes its tests locally, but no real lead is qualified, the data
seen so far does not support six leads a month, and nothing has run on a hosted service.

## Environments

| Environment | State |
| --- | --- |
| Local | Verified. Migrations applied through `20261229220000`. Automatic delivery off. |
| Vercel (Preview or Production) | Repository not linked to a project. Nothing deployed from this work. |
| Hosted Supabase | Repository not linked. No migration applied anywhere but locally. |
| Resend | No API key or domain configured. No real email has ever been sent. |
| Stripe | Test-mode keys locally. Live keys are refused by the app. |

Hosted accounts were not signed in to or inspected.

## Real permit data

County Excel reports for October and November 1-15, 2026, imported through the admin screen into a throwaway
database. Uploading them again imported nothing.

| Measured | Count |
| --- | --- |
| Rows in the two files | 917 |
| Commercial permits imported | 69 (848 left out by the import rules) |
| Relevant / potentially relevant / insufficient / excluded | 3 / 12 / 9 / 45 |
| Research candidates (not excluded) | 24 |
| Occupant identified at the address from the permit or a public page | 5 |
| Ambiguous | 4 |
| No occupant found | 15 |
| Candidates with a street address (13 with a suite or unit) | 24 |
| Businesses with a published phone or email found | 2 |
| Contacts verified by a person | 0 |
| Meeting all nine requirements | 0 |
| Approved and assignable | 0 |
| Matched to a customer | 0 |

- Of the 5 identified: 2 are a seasonal Halloween store, 1 a church, 1 a rescue squad, and 1 a medical practice.
- **One** candidate is a plausible cleaning-company prospect. It meets eight requirements and lacks only a verified
  contact. A call or an email reply could qualify it.
- All 24 were run through `qualify_lead`: 24 incomplete. All lack a verified contact; 23 also lack business, business
  type, address confirmation, opportunity and job title.
- One business was taken through identity (confirmed) and contact research (source-supported). The workflow worked.
  One business is too small a sample to measure research time or accuracy.
- Research method: one web search per address, plus the one business's own page. No paid data, no scraping, no
  calls. More effort would likely identify more occupants; how many is not measured.
- Classification weaknesses seen: a seasonal store and a sales office in a house garage came out "potentially
  relevant", and a county office "relevant". The rules were not changed.

## Can the source support six leads a month?

Not on this evidence.

| Stage | October (full month) | November 1-15 |
| --- | --- | --- |
| Imported | 39 | 30 |
| Research candidates | 12 | 12 |

That is roughly 12 to 24 candidates a month (an estimate from six weeks). This pass found one served-specialty
business in 24. Six qualified leads needs about one in two to one in four of all candidates to be identified, to fit a
specialty and to answer a call. The December 28 desk study (`lead-supply-pilot.md`) reached the same conclusion on a
different sample: 7 of 50 fit the specialties, none verified. Up to three companies can share a lead, so supply does
not have to be six per company, but it has to be six per service area and specialty.

**Recommendation:** decide the guarantee again before charging anyone. It has not been changed.

## Defects found and fixed

| Defect | Fix |
| --- | --- |
| The research screen could qualify a lead although another lead at the location was recorded for the same business under another name | `qualify_lead` refuses until the concern is marked checked |
| The job's claim, accepted and failed calls could be replayed indefinitely | Each also needs a signature under five minutes old |
| The job's note signature covered only the run, not what was noted | Every field is signed |
| The signed email digest let text move between subject and body | Each part is digested separately |
| Signature comparison was a plain text comparison | Digests are compared |
| The job received company names and recipient addresses it did not use | Removed |
| A run out of time left no record, and could leave the same companies each time | Recorded as "Left for next run"; longest unattended go first |
| A slow email service could carry a run past its limit | No further retry once the time budget is spent |
| Nothing told the operator about a failed or stopped run | Overview shows it; optional `ALERT_EMAIL` |
| Unconfirmed sends past the retry window looked like any other | Labelled "settle by hand" |

## The seven visitor-callable functions

| Function | Signed content | Expires |
| --- | --- | --- |
| `job_start` | time | 5 minutes |
| `job_draft` | company, time | 5 minutes |
| `job_begin` | company, report number, fingerprint, email digests, time | 5 minutes |
| `job_claim` | send, time | 5 minutes |
| `job_accepted` | send, provider message id, time | 5 minutes |
| `job_failed` | send, outcome, error text, time | 5 minutes |
| `job_note` | run, company, outcome, detail, time | 5 minutes |

Tested: each refuses a wrong signature; old and altered signatures are refused; customers and visitors cannot use the
admin controls. All are `security definer` in `private` with an empty search path, behind `security invoker`
wrappers. None returns the secret.

What remains true:

- `REPORT_SENDING_SECRET` is privileged. Holding it and the public key allows reading any company's report draft and
  driving sends.
- A call captured from the server's own traffic can be repeated for five minutes.

## Report delivery

Verified locally against a stand-in mail server: eligibility, no redelivery, snapshots, empty reports not sent,
cross-company isolation, cron secret, repeated and overlapping runs, lost answers, refusals, pause and retry, bounce
handling. **Not verified:** real Resend acceptance, sender identity, webhook tags, the email in real mail programs,
and Vercel's scheduler.

## Hosting needed for a supervised pilot

Terms and prices read December 29, 2026.

- **Vercel Pro** ($20 a month). Hobby is for "personal or non-commercial use"
  ([terms](https://vercel.com/legal/terms)). Two daily runs are enough; nothing needs to change in `vercel.json`.
- **Supabase Pro** (from $25 a month) is advisable: Free projects pause after a week of inactivity and have no
  automatic backups ([pricing](https://supabase.com/pricing)).
- **A domain verified in Resend**, and custom SMTP in Supabase for sign-up email.

Capacity: a run starts no new company after 40 seconds. At a few seconds a send, that suits tens of companies; it has
not been measured with real Resend.

## Decisions needed

1. **The six-lead guarantee**, given the supply above.
2. **How testers get access.** Reports need a subscription, and `pnpm subscription:set` works only locally. Options:
   Stripe test mode on the hosted pilot (no money moves, testers enter a test card), or a new free-pilot access
   feature (not built).
3. **Do not contact:** today it warns and does not stop delivery, and erasing the contact loses the record. A
   suppression list is required before any outreach.
4. **Erasing a contact** leaves copies on leads, including ones not yet sent. Should an unsent report be held?

## Still open

- Another name not recorded on the business still passes the duplicate check.
- Evidence links are not opened or checked.
- An alert email cannot report that runs have stopped altogether; only the Overview does.
- Not tested in Safari, Firefox, on real phones or with a screen reader.
- The registration test on hosted Supabase has not been run.
