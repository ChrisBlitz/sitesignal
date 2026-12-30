# SiteSignal: product requirements (current product)

As built on December 30, 2026 (through M34). This describes what the code does today, not the original plan. `SPEC.md` holds the business rules. "SiteSignal" is a temporary name.

## 1. Status at a glance

- **Not live.** Nothing is deployed, no hosted database, no real email has been sent and no real money has moved.
- **Customer demand is unmeasured.** No cleaning company has been interviewed; a research plan is ready (`m34-customer-demand-validation.md`).
- **No qualified leads yet.** About six months of Loudoun permits give 3 locations worth a call and 14 needing review. Before M33 it was 7 and 11; desk checks (M32) had ruled out 4 of the 7 (`m33-results.md`). Nobody has been contacted.
- **The six-lead guarantee is not supported by supply**, even with another county and more business types assumed (`m33-county-and-category-supply.md`). No county or category was added.
- Built and tested: the customer app, the admin app, permit collection, research, matching, reports, billing (Stripe test mode).
- Built but switched off: public website (home, pricing, FAQ, privacy, terms), drafts awaiting legal review.
- Not built: outreach of any kind, a second county.

"Automatic" below means the code does it without a person **once it is running**. Today nothing runs on a schedule.

## 2. Product

**Problem.** Small commercial cleaning companies find work through referrals and cold calls, and rarely learn that a business is moving into or remodeling a space nearby.

**Solution.** Find commercial building permits, work out which business is there, confirm a contact with a person, and send matched companies two reports a month.

**Customers.** Commercial cleaning companies in Loudoun County, Virginia (general office and medical office), about 5–20 employees.

**Users.** A company owner (customer app) and one internal administrator (admin app).

**Offer.** $99 first month, then $150 a month, no commitment. At least six qualified leads per billing period or that period is refunded in full. Ten is a target only. Each lead goes to at most three companies.

## 3. End-to-end flow

| # | Step | Who does it | How |
|---|---|---|---|
| 1 | Collect permits | Automatic, or admin | Daily county map service run, or manual entry, CSV, county Excel upload |
| 2 | Filter and rank permits | Automatic | Fixed rules |
| 3 | Find the likely business | Automatic | Public listings; proposes only |
| 4 | Confirm the business | **Admin** | Reviews the evidence and the occupancy status |
| 5 | Verify a contact | **Admin** | A real phone call or email reply |
| 6 | Write why they may need cleaning | Drafted automatically; **admin confirms** | One button fills the form |
| 7 | Qualify the lead | **Admin** | All nine requirements, then approval |
| 8 | Match to companies | Admin, or automatic if switched on | Rules enforced by the database |
| 9 | Send reports | Admin, or automatic if switched on | Email; leads appear in the customer's account |
| 10 | Track outreach | **Customer** | Status and notes |
| 11 | Guarantee and refunds | Counting automatic; **admin approves** | Stripe refund |

**Steps 4–7 are the bottleneck and are fully manual.** No lead can reach a customer without them.

## 4. Automation

### 4.1 Automatic (no one needs to act)

| What | Detail | Limit |
|---|---|---|
| Permit collection | Loudoun's public map service, last 180 days; repeats skipped; changes flagged, never overwritten | Needs the daily run scheduled (not set up). The service has no applicant or structure type, and returned 83% of the spreadsheet's permits in one comparison |
| Removing irrelevant permits | Homes, data centers, work with no tenant space, unserved business types | Rules not validated by independent review |
| Listing download | Overture Maps, NPPES, Loudoun business accounts; refreshed weekly | Loudoun only |
| Business research | Matches address and suite (county legal and trade names too), groups duplicates, grades the evidence, proposes a business | Never confirms. Names a business at 28 of 213 locations |
| Occupancy status | Strongly supported, likely, conflicting, outdated or unknown, with reasons | 6 likely, none strong, of 114 in play. Outdated evidence goes to review, not the call list; otherwise advisory |
| Lead form and cleaning reason | "Fill from research" enters name, type, who to ask for, reason, evidence note and published contact | Fills empty fields only; confirms and verifies nothing. 12 locations |
| Task list | Admin → Overview shows everything waiting for you, urgent first | |
| Readiness check | Shows which of the nine requirements each lead lacks | Qualifies nothing |
| Concerns | Flags duplicates, contradicting research, flagged contacts, newer county rows | Admin decides |
| Company eligibility | County, specialty, subscription, three-company limit, no repeats | Enforced on every assignment |
| Guarantee count | Delivered leads per billing period, excluding incorrect and confirmed disputed ones | |
| Subscriptions | Renewals, payment status, 7-day grace, unpaid invoice voided | Stripe test mode. The daily run re-checks Stripe for lost notifications; not running yet |
| Delivery status | Bounces and deliveries recorded from Resend | Resend not set up |
| Account emails | Address confirmation and password reset | Local only so far |
| Refund email | One email when a refund succeeds | Resend not set up |

### 4.2 Automatic only after you switch it on (off today)

| What | To enable | Behaviour when on |
|---|---|---|
| Daily pipeline | Hosted database, GitHub secrets, `PIPELINE_ENABLED=true` | Runs 10:30 UTC: collect, research, check, match, check subscriptions. Three attempts per stage; GitHub emails on failure |
| Watchdog | Same switch | Runs 16:15 UTC; fails on a stale, stuck or failed run or an unconfirmed send; can post to a webhook |
| Website checks | `RESEARCH_WEBSITES=1` | Reads business websites that robots.txt allows, for address, phone and email. Little gain measured |
| Public website | `PUBLIC_SITE=1` | Home, privacy and terms pages |
| Matching | Switch on Admin → Operations, with a reason | Assigns only when every eligible company fits in the open spots; otherwise the admin chooses |
| Report delivery | Hosting, Resend, secrets, then the switch on Admin → Reports | Runs 13:00 and 21:00 UTC. Sends on day 14 and two days before the period ends, plus one top-up while short of six. Retries safely; no duplicates. Pause per customer |
| Alerts | `ALERT_EMAIL`, `ALERT_WEBHOOK_URL`, `HEARTBEAT_URL` | Email when a run needs a look; ping so an outside watcher notices silence |

### 4.3 Manual (admin)

| Task | Notes |
|---|---|
| Run research or the pipeline | `pnpm research:run`, `pnpm pipeline:run`, until scheduled |
| Upload the county spreadsheet | The app does not download it |
| Accept or reject proposed businesses | |
| Review doubtful locations | 14 today: conflicting sources, outdated evidence or a doubtful business type |
| Find contacts beyond published listings | Each with its source |
| **Call or email to verify** | A website or directory listing never counts |
| Write the cleaning reason and confirm the evidence | Editing either clears the confirmation |
| Choose who to ask for | A job title |
| Qualify each lead | One at a time |
| Assign companies | Unless automatic matching is on |
| Preview, introduce and send reports | Unless automatic delivery is on |
| Settle an unconfirmed send | "Sent" needs Resend's signed evidence |
| Decide disputes; mark leads incorrect | |
| Approve, retry or close refunds | Nothing alerts the admin; open Admin → Billing |
| Block or unblock a company | With a reason |
| Create admin accounts | By script |

### 4.4 Manual (customer)

Register, confirm email, set up the company (areas and specialties), subscribe, read and print reports, contact the businesses, record status and notes, report a bad lead (choosing the kind of problem) within 14 days, manage card and cancellation in Stripe's portal.

### 4.5 Never done by the product

Contacting prospects, automated sales email or calls, AI-generated research, verifying a contact, qualifying a lead, scraping closed sources, adding counties.

## 5. Requirements

### 5.1 Qualification

A lead is qualified only with all nine, plus admin approval:

1. Business name
2. Business type
3. Address confirmed as the business's location
4. Project type
5. Permit issue date
6. Permit number
7. Plausible cleaning opportunity, with evidence
8. A phone verified by a call, or an email verified by a reply
9. A job title to ask for

The permit supplies 4, 5, 6 and the address text. A person supplies or confirms the rest.

### 5.2 Customer app

| Screen | Requirement |
|---|---|
| Sign up and onboarding | Email first, then name, company, password; at least one county (or waitlist) and specialty |
| Overview | Period, subscription, leads this month, contacted, interested, won, guarantee progress |
| Leads and lead detail | Search and filter; why, permit facts, who to ask for, contact, source; statuses with notes and undo |
| Reports | History and printable report |
| Company settings | Profile, areas, specialties |
| Billing | Plan, next date, history, refunds, guarantee explained, Stripe portal |
| Account settings | Name; email shown, not editable |

### 5.3 Admin app

Overview (task list), Operations (runs, supply by month, what needs a person), Work queue, Permits (add, import, edit, history), Lead research (with contacts and identities), Auto research (with CSV export), Verification, Qualified leads, Early Watch, Customers, Matching, Disputes, Reports, Billing.

### 5.4 Data and security

- Supabase Auth and row-level security; a company sees only its own data. Research is admin-only.
- Rules that matter (qualification, three companies, no repeats, send evidence) are enforced in the database.
- Delivered leads are frozen copies; later corrections don't rewrite them.
- Estimates are labelled; missing information is never filled with a guess.
- A permanent do-not-contact list, kept as fingerprints. No outreach exists.
- A proposed automatic-approval rule is shown in the work queue and is **off**: only an admin qualifies.
- No privileged database key in the web app. The research and pipeline scripts use one, server-side.

### 5.5 Technology

Next.js, TypeScript, Tailwind, shadcn/ui, Supabase, Stripe, Resend, Zod, Vitest, Playwright; planned hosting on Vercel.

## 6. Success measures

| Measure | Target | Today |
|---|---|---|
| Qualified leads per month | 6 or more | 0 |
| Locations converting from "worth a call" to qualified | Not set | Not measured |
| Paying customers | 3 at $99 | 0 |
| Cleaning companies approached | 20 | Not recorded |

## 7. Before launch

1. Show demand and supply: interview 5 to 10 cleaning companies; call the 3 locations on the list, review the 14, measure how many qualify.
2. Decide the guarantee.
3. Get written permission for commercial use of the Loudoun business lists; Fairfax if it is wanted.
4. Any future outreach must check the do-not-contact list before every send.
5. Review the privacy policy and terms; add source attribution to customer reports where needed.
6. Set up hosting (Vercel Pro, Supabase), a verified email domain and Resend; run the hosted registration test.
7. Finish Stripe: live payments are refused by the code today; settle sales tax with an accountant.
8. Turn on the public website after review.

## 8. Out of scope

Outreach, CRM integrations, mobile apps, exclusive leads, advanced analytics, referrals, automatic geographic expansion.
