# SiteSignal: build handoff

Read this whole file before writing code. Then look through `design/` and reply with a short plan and any questions. Don't build everything in one pass: follow the build order in section 11 and stop after each step so I can check it.

## 1. What this is

SiteSignal sells small commercial cleaning companies a list of businesses that are likely to need a cleaner soon. We find them in public building permits, research each one by hand, and send customers two reports a month.

- First market: Loudoun County, Virginia. More counties later.
- Customers: small commercial cleaning companies (general office and medical office cleaning).
- There are two apps: a customer app, and an internal admin app for research, matching and sending reports.
- "SiteSignal" is a temporary name. Do not use "Permitline" anywhere. Keep the name in one constant (`lib/brand.ts`) and read it from there on every screen, page title and email.

## 2. What exists today

A clickable design prototype. No backend, no database, no real data. Nothing in it saves.

Files in `design/`:

| File | What it is |
|---|---|
| `Main.dc.html` | Customer app: every screen, plus the sample data and logic at the bottom |
| `Admin.dc.html` | Admin app: same structure |
| `kit.css` | Design tokens, component styles and responsive rules |
| `System.dc.html` | Color, type and component reference |
| `Brand.dc.html` | Logo and product name |

These files use a design tool's own template format (`sc-if`, `sc-for`, `{{ }}`), so they won't run in a browser by themselves. Use them as the reference for layout, wording, styles and rules. Rebuild the screens as real components. Do not copy the template syntax into the app.

If the design and this file disagree, this file wins. Tell me about the conflict.

## 3. Rules that must not change

These are decided. Enforce them on the server and in the database, not only in the interface.

### Pricing
- First month: $99. Every month after: $150.

### Six-lead guarantee
- Each customer is guaranteed **six qualified leads per monthly billing period**.
- Ten a month is our target. It is **not guaranteed**, and any screen that shows it must say so.
- There are two reports a month. Leads from both count toward one total. Never apply the guarantee to a single report.
- A lead counts in the billing period when it is **delivered**, not when the permit was issued.
- If a period ends with fewer than six, refund that period's **full plan price** in cash to the customer's card: $99 for the first month, $150 after that.
- No partial refunds. No account credits. Nothing carries forward.
- Every period is judged on its own. Two short months in a row mean two separate full refunds. An earlier refund or discount never changes a later one.

### Lead qualification
A lead can be marked qualified only when all nine are true:

1. Identifiable business (name)
2. Business type
3. Address, confirmed as this business's location
4. Project type
5. Permit issue date
6. Permit number
7. Plausible cleaning opportunity
8. Working business contact
9. Someone to ask for

Details:
- **Cleaning opportunity (7)** needs a written reason, an evidence source, what that source says, and a researcher's confirmation that the evidence supports the reason. There is **no minimum character count**. Editing the reason or the evidence clears the confirmation.
- **Working contact (8)** needs one business phone **or** email, confirmed by a phone call or an email reply. A website listing alone doesn't count.
- **Someone to ask for (9)** is a job title, such as office manager, facilities manager, property manager, practice manager or building manager. A person's name is **not** required.
- **Optional, never blocks qualification:** named decision-maker, direct phone or email, square footage, estimated opening window, builder or property manager.
- A lead in a county that isn't live can be qualified. Show a warning that no customer can receive it yet.

### Matching
- A lead goes to **three companies at most**.
- A company can receive a lead only if it serves the lead's county, does the matching specialty (medical and dental need medical cleaning, everything else needs general office), has an active subscription, and hasn't already been sent this period's report.
- When a company can't be assigned, show the reason in place of the button.
- Once a report is sent, its leads can't be removed from that customer.

### Honesty about data
- Always show whether a fact is verified (with a date), copied from the permit, or our estimate.
- Solid marks mean verified. Dashed marks mean estimated, missing or still open. Keep this everywhere.
- Never show an estimate as a fact, and never fill a missing contact with a guess. Show "Not found".

## 4. Customer app

| Screen | What it does |
|---|---|
| Overview | Greeting, company, billing period, subscription status. Four numbers: qualified leads this month, contacted, interested, won. Guarantee progress: six slots plus four toward the target. Seven recent leads, two recent reports. |
| Leads | Search (business, city, permit, address). Filters for county, business type, project type and status. Click a row to open it. |
| Lead details | Why they may need cleaning and what that's based on, permit facts, who to ask for, business phone and email, extra details, permit source. Status tracking and notes. |
| Reports | History with reporting period, lead count, billing period total, delivery date and status. Open or download. |
| Report detail | Reads like a written report, not a spreadsheet. |
| Company settings | Profile, service areas, specialties. At least one of each is required. |
| Billing | Plan, price, next billing date, card, history, guarantee refunds, guarantee explained in plain words. Button to the Stripe customer portal. |
| Account settings | Name, email, report email on or off. Log out asks for confirmation. |

Lead statuses, in order: Not contacted, Contacted, Responded, Interested, Quote requested, Won, Lost, Not a fit. Changes save right away and offer Undo. Each customer has their own status and notes for a lead. Customers must never see each other's.

"Interested businesses" counts Interested plus Quote requested.

## 5. Admin app

Separate route group, admin role only.

| Screen | What it does |
|---|---|
| Overview | Permits imported, leads researched, qualified, Early Watch, active customers, reports awaiting delivery. Things that need attention. |
| Work queue | What's ready to approve, what needs a second look, what's missing, and which companies to give each lead to. |
| Permits | Search and filter. Add one by hand, import a CSV, or upload the county's Excel report. |
| Lead research | Queue on the left, original permit and form in the middle, live nine-item checklist on the right. The Qualify button stays off until all nine pass. |
| Qualified leads | List with how many of the three spots are used. |
| Early Watch | Real prospects that are too early. Why it's waiting, estimated opening, date to check again. |
| Customers | Service area, specialties, leads this period, status. |
| Matching | Pick a lead, see its three spots, assign or remove companies. |
| Reports | Pick period and customer, preview leads and the email, see the month's guarantee total, then send. Sending needs confirmation. Turn scheduled delivery on or off, pause a customer, and see what each run did. |
| Billing | Plan, leads this period, refund due, next invoice, payment status. Refund log. |

Permit research statuses: New, In research, Qualified, Early Watch, Not relevant.

CSV columns, in order: `permit_number, address, city, county, project_type, issue_date` (YYYY-MM-DD). Preview before importing. Skip and explain bad rows: missing value, duplicate permit number, unknown project type, bad date.

Project types: Tenant improvement, New construction, Interior alteration, Change of use, Occupancy only (M19).
Business types: Medical office, Dental office, Professional office, Business center.

## 6. Suggested stack

Tailwind and shadcn/ui are required by the design brief. The rest is a suggestion, so say so if you'd choose differently.

- Next.js (App Router), TypeScript, Tailwind, shadcn/ui, Lucide icons
- Postgres, with login and row-level security (Supabase covers all three)
- Stripe Billing and the Stripe customer portal
- A transactional email service, such as Resend
- Zod for validation shared by forms and server
- Vitest for the rules in section 3

## 7. Suggested data model

- `companies`: name, website, phone, employee_range, status (active, paused, waitlist), stripe_customer_id
- `users`: company_id (empty for admins), name, email, role (customer, admin), report_emails
- `counties`: name, state, is_live
- `company_counties`, `company_specialties` (office, medical)
- `permits`: permit_number, address, city, county_id, project_type, issue_date, applicant, description, research_status
- `leads`: permit_id, business_name, business_type, address_confirmed, phone, email, ask_for_title, contact_confirmed_by, contact_confirmed_at, reason, evidence_source, evidence_detail, evidence_confirmed, qualified_at, plus the optional fields, each with a source (verified, permit, estimate)
- `early_watch`: permit_id, waiting_reason, estimated_opening, recheck_on
- `lead_assignments`: lead_id, company_id, report_id, delivered_at. Unique on lead and company. Three per lead at most.
- `lead_activity`: assignment_id, status, plus separate notes with timestamps
- `reports`: company_id, name, period_start, period_end, status (draft, sent), sent_at
- `billing_periods`: company_id, starts_on, ends_on, plan_price_cents, amount_charged_cents, stripe_invoice_id
- `guarantee_refunds`: billing_period_id (unique), leads_delivered, plan_price_cents, refunded_cents, stripe_refund_id, status, sent_at

Notes:
- The three-company limit must hold if two admins click at once. Use a transaction with a row lock, or a database trigger.
- Store money in cents. Store times in UTC and use America/New_York for period boundaries.
- Row-level security: customers can read only leads delivered to them.

## 8. Refund logic

Run after a billing period closes:

1. Count leads delivered to that company between the period's start and end, across all reports.
2. Six or more: nothing is due.
3. Fewer than six: create one refund record for the full plan price of that period.
4. The unique key on `billing_period_id` stops a double refund. Also send Stripe an idempotency key.
5. Never look at other periods.

Start with an admin approving each refund before it goes out. It can be automated later.

**Check this first:** a Stripe refund generally can't be larger than what was paid on that charge. If an invoice was discounted below plan price, a card refund can't cover the full amount. The easiest fix is to never discount invoices outside the $99 first month. Confirm in Stripe's current docs, and ask me before building any workaround.

## 9. Design rules

Exact values are in `design/kit.css`.

| Use | Color |
|---|---|
| Customer sidebar | `#14243A` |
| Admin sidebar | `#0D1929` |
| Buttons and links | `#117A72` (hover `#0D645D`) |
| Progress and status marks only | `#168C83` |
| Selected rows | `#E7F4F1` |
| Page | `#FFFFFF`, with `#F7F8FA` for table heads and side panels |
| Text | `#182230`, secondary `#697586` on white and `#5B6778` on tints |
| Borders | `#E4E8ED` |
| Success, warning, error marks | `#21865B`, `#C58A32`, `#C65353` |
| Warning and error text | `#85570F`, `#A63C3C` |

- Don't put white text on `#168C83`. It fails the contrast standard, which is why buttons are darker.
- Font: Geist, with Geist Mono for permit numbers. Body 13/20, page titles 20/28, small text 12/18.
- Sidebar is 240px, shrinks to 60px icons at 1100px and below, and becomes top navigation on phones. Tables turn into cards at 640px.
- Test at 1440, 1200, 1024, 768 and 390px. No sideways scrolling.
- Avoid gradients, glass effects, decorative charts, oversized headings and big rounded cards.
- Write interface text in plain words. Reuse the wording in the design.
- Every list needs loading, empty and error states. Every form needs validation and a clear saved message.
- Use real buttons, links and labels. Everything must work by keyboard. Touch targets are at least 44px on phones.

## 10. Sample data

Everything in the design is fictional: businesses, people, addresses, permits. Use it to seed development only. Keep the "Sample data" banner wherever it shows, and never seed it into production. Permit numbers starting with `SMP-` are fake.

## 11. Build order

1. Project setup, brand constant, design tokens, app shell and sidebar
2. Database, login, roles, row-level security, seed data
3. Section 3 rules as plain functions, with tests
4. Admin: permits, CSV import, research and qualification
5. Admin: matching, then report preview
6. Customer: leads, lead details, statuses, notes
7. Customer: overview, reports, settings
8. Report emails and downloads
9. Stripe subscription, portal, billing screens, refunds
10. Phone and tablet pass, empty and error states, accessibility check

Tests that must exist:
- Qualifying fails when any one of the nine is missing, and passes with no name and no optional details
- Phone only passes. Email only passes. Neither fails
- A one-sentence reason passes when its evidence is confirmed. Editing it clears the confirmation
- A fourth company can't be assigned, even with two requests at once
- 3 + 3 leads across two reports meets the guarantee
- 5 leads gives one $150 refund. In a first month it gives $99
- Two short months give two full refunds
- Running the refund job twice still gives one refund
- One customer can't read another's leads, notes or statuses

## 12. Not decided yet

Ask me before building anything that depends on these:

- Final product name
- Mid-month signups: does the billing period follow the signup date or the calendar month, and how do the two report dates line up with it?
- Can a customer cancel mid-period, and does the guarantee still apply?
- Download format for reports (PDF is the likely choice)
- How permits get in at first: by hand, CSV, or pulled from the county automatically. If automatic, check the county's terms first
- Who counts as an admin at launch, and how they get invited

## 13. Working rules for Claude Code

- Ask before adding a paid service or a large dependency.
- Keep secrets in `.env.local`, make sure git ignores it, and keep an `.env.example` with names only.
- Use Stripe test mode until I say otherwise.
- Never email a real customer or prospect from development.
- Commit after each working step with a clear message.


# Required clarifications before implementation

Apply these additions to the existing handoff. Preserve all existing product decisions, design references, screens, and build order unless explicitly changed below.

## A. Refund handling

Clarify Section 8:

- Each billing period is evaluated independently.
- If the full subscription payment was collected and the guarantee was missed, refund the full plan price to the original payment method.
- If payment was never collected, waive the amount owed for that billing period. Do not attempt a refund for money that was never collected.
- Never use account credits, partial refunds, or carry-forward balances.
- A previous refund must never affect a later billing period.
- Prevent duplicate refunds using a unique billing-period record and Stripe idempotency keys.
- Do not introduce discounts beyond the approved $99 introductory month without approval.

Before implementing, verify the refund and invoice-waiver behavior against current Stripe documentation. Do not invent a workaround.

## B. Contact verification

For qualification requirement 8, store:

- Contact type: phone or email.
- Contact value.
- Verification method.
- Verification date.
- Researcher who verified it.

A website listing alone does not qualify as verification.

For requirement 9, a job title is sufficient. A person's name is optional.

## C. Technology stack

Use the following approved stack:

- Next.js App Router
- TypeScript strict
- Tailwind CSS
- shadcn/ui
- Lucide React
- Supabase PostgreSQL, Auth, and RLS
- Stripe Billing and Customer Portal
- Resend
- Vercel
- Zod
- React Hook Form
- Vitest
- Playwright
- pnpm

Do not substitute frameworks or introduce unnecessary dependencies without asking first.

Use official SDKs and documented integrations.

## D. Research verification states

The admin research workspace must distinguish:

- Not researched
- Research attempted, information unavailable
- Verified
- Failed verification

Missing information must never be treated as verified.

Changing a verified field must invalidate its previous verification where appropriate.

## E. Billing period dependency

Do not implement subscription billing, guarantee calculations, or report scheduling until the owner approves the billing-period model.

Recommended default: each billing period follows the customer's subscription anniversary rather than the calendar month.

The guarantee counts qualified leads delivered during that specific billing period, across both reports.

Ask the owner to approve the model before proceeding.

---

# Owner decisions since this handoff

These are newer than everything above and in `SPEC.md` and `CLAUDE.md`, and override them where they differ.
Each notes when it is built.

## Milestone status

- M1 to M8 are complete.
- **M9 (qualification, Early Watch, mark incorrect) is complete.** The owner approved closing it on December 28,
  2026, after an audit and its fixes (commits `dae01de`, `95bca50`, `e850f70`, `adc5fe9`).
- **M10 (companies, onboarding, settings) is complete.** The owner approved it on December 28, 2026, subject to a
  migration-safety and blocking check. That check led to a follow-up migration
  (`20261229070000_companies_existing_records.sql`).
- **M11 (matching) is complete.** The plan and its three decisions were approved on December 28, 2026
  (`docs/m11-plan.md`), and the owner approved closing it the same day (commits `0040da5`, `b84b0d8`, `7703e08`).
- **M12 (customer leads and lead details) is complete.** The owner approved closing it on December 28, 2026.
- **M13 (outreach status, notes, disputes) is complete.** The owner approved the plan and its three decisions
  (`docs/m13-plan.md`) and approved closing it on December 28, 2026.
- **M14 (report drafting and preview) is complete.** The owner approved the plan (`docs/m14-plan.md`) and approved
  closing it on December 28, 2026.
- **M15 (sending and delivery) is complete.** The owner approved closing it and its five decisions on December 28,
  2026, with one added rule: nothing is marked sent without evidence that Resend accepted it.
- **M16 (customer overview, reports and account settings) is complete.** The owner approved closing it on December
  28, 2026.
- **M17 (billing and subscriptions) is complete.** The owner approved closing it on December 28, 2026. It passed
  verification in Stripe test mode; it is **not approved for live payments**.
- **M18 (guarantee refunds) is complete.** The owner approved closing it on December 28, 2026. Test mode only;
  live payments are still not approved.
- **M19 (county report import, responsive and accessibility QA) is complete.** The owner approved the implementation
  and asked for the QA and a real-file test before closing; both passed on December 29, 2026. See "County report
  import (M19)" and "Responsive and accessibility QA (M19)". The security review and deploy checklist that the first
  plan also put in its last milestone have not been done.
- **M20 (permit classification and scoring) is complete.** The owner approved closing it on December 29, 2026. Its
  rules are provisional. See "Permit classification (M20)".
- **M21 (business identification) is complete.** The owner approved closing it on December 29, 2026; the code is
  commit `21ce600`. It has not been tried on real county permits, and the alternate-name duplicate gap must be fixed
  before larger-scale lead creation. See "Business identification (M21)".
- **M22 (contact research) is complete.** The owner approved closing it on December 29, 2026; the code is commit
  `b452bb5`. It has not been tried on real businesses. Any future outreach must enforce do-not-contact before
  sending. See "Contact research (M22)".
- **M23 (qualification and matching work queue) is built** (December 29, 2026) and waits for the owner's review. See
  "Work queue: qualification and matching (M23)". It is commit `f512d5b`; the owner then asked for M24.
- **M24 (automatic report delivery) is built** (December 29, 2026) and waits for the owner's review. It is off, and
  has not run against Vercel or Resend. It is commit `4ba594c`. See "Automatic report delivery (M24)".
- **M25 (real-data validation and pilot readiness) is not complete** (December 29, 2026). The local work is done and
  the verdict is **not ready for a pilot**: no real lead is qualified, supply does not support the guarantee, and
  nothing has run on a hosted service. See `docs/m25-pilot-readiness.md`.
- **M26 (lead supply validation) is built** (December 29, 2026) and waits for the owner's review. Verdict: **supply
  insufficient for the current business model**. Eleven months of county data were measured, no lead is qualified,
  and named medical and office permits average 4.7 new locations a month. The guarantee, price and billing are
  unchanged; the owner has to decide about the guarantee. See `docs/m26-lead-supply-analysis.md`. M27 has not been
  started.

**M26 changes.** Three classifier corrections; research queue ordered by what is known, with a next step; county
imports over 1,000 rows now report every row; erasing a contact removes it from unsent leads and stops it being sent;
do-not-contact survives erasure; a shared phone or email at one location is flagged as a possible duplicate; optional
`HEARTBEAT_URL`; `scripts/supply-report.mjs`. Migration `20261229230000_supply_and_erasure.sql`, applied locally
only. Apply it with the other two before any deployment.

- **M28 (automated business research) is built** (December 29, 2026) and waits for the owner's review. It proposes
  businesses and verifies nothing. It does not fix supply: 19 served locations worth checking in eleven months, 4 of
  them named by the permit. See `docs/m28-results.md` and "Automated research (M28)".

## Known limitations carried forward

- While a lead is still in research, permits at different locations can be grouped under it (as approved in M8).
- Invisible characters inside a business name can defeat duplicate matching.
- Safari, Firefox, real phones and screen readers are untested.
- Migration filenames are numbered by hand. A new one must sort after the last one in `supabase/migrations/`.
- The protections have the limits in "Where the database's protections stop" below.
- **No real email has ever been sent.** Sending is tested against a stand-in for Resend. It needs a Resend account,
  a verified domain, an API key and a webhook before it can reach a customer.
- An unconfirmed send is not retried on its own, and nothing outside the app tells an admin about it, or about a
  bounce.
- A bounced report can't be sent again. Its leads are already in the customer's account and still count.
- Without the Resend webhook, an unconfirmed send can only be retried (for 23 hours) or marked not sent. That
  Resend's real notifications carry the tag naming the send has not been checked against the real service.
- Nothing tells an admin about a new dispute, or a customer about its answer, outside the app. An admin has to open
  Disputes.
- A dispute can't be withdrawn or reopened, and a note can't be edited or deleted.
- A company gets leads only with a paid subscription. For development without Stripe, use `pnpm subscription:set`.
- The report email has not been tried in any real email program, and has no link into the app.
- The Reports screen shows only the current period. A report not sent before its period ends drops off the list; its
  leads stay assigned and appear in the next period's report. It lists every company on one page.
- The Matching screen lists every company on one page. It will need paging or search well before 1,000 companies.
- The Disputes screen shows every open dispute and the latest 20 decided; older ones are kept but not shown.
- Onboarding, the admin Customers and Disputes screens and the list of due reports have no design to follow.
- Blocking is enforced at assignment, not yet at sending; see "Company blocking".
- A business entered under another name gets past the lead duplicate check. To be fixed before larger-scale lead
  creation; see "Business identification (M21)".

## Company blocking

**As of M11, blocking stops assignment** and removes the company's unsent assignments.

| Where | Today | Must be enforced by |
|---|---|---|
| Admin Customers | Block, unblock, history, status | Built |
| Customer screens | "Your account is on hold" notice, without the reason | Built |
| Sign-in and Company settings | Allowed, as approved | Stays allowed |
| Assigning a lead | Refused; unsent assignments are removed | Built (M11), in the database |
| Preparing and sending reports | Do not exist. Sent copies are kept when a company is blocked | **M14, M15** |
| Viewing leads already delivered | Allowed while blocked | Built (M12) |
| Charging | Blocking stops renewal; refunds are decided with M18 | Built (M17) |

The database already refuses lifting a block or editing its history by anyone but an admin or the database owner.

## Companies from before M10

The M10 migration drops the old `status` column (`active`, `paused`, `waitlist`), and **its values can't be
recovered afterwards**. No production database exists, and the app never wrote any value but the default, so
nothing is expected to be lost. The check to run before upgrading any database that holds companies is in the
README.

The follow-up migration keeps what else there was: companies with an area and specialty stay onboarded, a county
that was never covered becomes a waitlist entry, and old free text is kept without blocking later changes.

## Billing and guarantee

- A period short of six is decided when it ends, after any top-up report. Dispute windows are waited for only when
  a met period could still drop below six. (Built.)
- One top-up report may be sent before a period ends while a customer is still short of six. (M14)
- An admin may mark a delivered lead incorrect up to 90 days after its period ends. The period is then
  recalculated; below six gets the full applicable refund. The customer's own 14-day dispute window is unchanged. (M18)
- The $99 first month is once per customer, identified by the company record. A shared payment card alone does not
  deny a separate company the price. (M17)
- An invoice still unpaid when its period ends is cancelled; no service is given for an unpaid period. (M17)

## Leads and research

- One lead per business per physical location. Permits for the same business at the same location are grouped under
  it. Other locations, and distinct businesses in one building, are separate leads. The guarantee counts leads,
  never permits. (Built: grouping in M8, one qualification per lead in M9.)
  - The database refuses a duplicate on every write path. "Suite", "Ste", "Unit" and "#" read the same, as do
    standard street abbreviations and legal endings such as LLC. Different suites or floors are different locations.
    An address with no unit counts as the same location as one in that building with a unit. (Built; the last point
    was decided during the build and can be changed.)
  - A permit correction is never refused for creating a duplicate. The conflict is shown, and the database holds
    the newer lead back from qualification. (Built.)
- A permit locks when research is first saved, not when opened. Later fixes use a correction with a reason. (Built.)
- A contact is verified only when a real person responds and confirms the business and location. Voicemails,
  automated replies and website listings do not count. (Built.)
- Evidence sources: Permit record, Phone call, Email reply, Business website, Other public source. (Built.)
- Changing a business's name clears what was verified about its address and contacts. (Built.)
- Where several permits are grouped, the one research started on supplies the lead's number, issue date and project
  type; the researcher can choose another. (Built.)
- Correcting a researched permit: a new address or city clears the address confirmation and both contact
  verifications. A new description or project type clears the evidence confirmation when the evidence source is the
  permit record. (Built.)
- Phone and email each have their own state and confirmation. Each optional detail shows its source; the opening
  window is always an estimate. These two differ from the design PDF. (Built.)
- A saved draft can't be discarded, and one permit can't produce two leads. (Built.)
- A qualified lead is locked. Reopening it needs a reason, returns it to In research, and it must be qualified
  again. (Built.)
- A correction to a qualified lead's permit that leaves any of the nine unmet returns the lead to In research, with
  the reason recorded. (Built.)
- Early Watch, Not relevant and incorrect leads still block a second lead for the same business and location.
  Reopen the old one instead. (Built.)
- An admin can undo "incorrect" with a reason while the lead has never been delivered to a company. Once delivered
  it is final. (Built: M9, and M11 refuses the undo for a delivered lead.)
- Early Watch needs a waiting reason and a date to check again. The estimated opening is optional and labelled an
  estimate. No business name is needed. Not relevant needs a reason. (Built.)
- A later permit for the same business and location can be added to a qualified, Early Watch, Not relevant or
  incorrect lead, and takes its status. The lead keeps its number and date. The admin is shown that status and must
  confirm, and the addition is recorded. A permit for another location is refused. While a lead is still in
  research, grouping works as it did in M8. (Built.)

## M9 audit fixes (approved and built December 28, 2026)

- A correction to any fact on a permit (including its number, issue date and applicant) puts open research and
  decision pages out of date.
- A decision on a permit with no lead is checked against the permit's version, so an old page can't overwrite a
  newer Early Watch note or Not relevant decision.
- A permit shows as **Incorrect**, never Qualified, once its lead is marked incorrect, including in filters.
- Text made only of spaces or invisible characters counts as empty, on screen and in the database.

## Where the database's protections stop

- **Signed-in admins**, through the app or the API: they can change leads only through the database functions.
  The nine requirements, duplicate rule, lead locking and history apply.
- **The server key** (`SUPABASE_SECRET_KEY`): can't write `leads`, `lead_permits`, `lead_contacts`, `early_watch`,
  statuses, notes, disputes or the history tables. Nor can it block or unblock a company, or write the block history. It is still powerful.
  It can create an admin and then act as that account, add permits and edit permit facts, change a permit's research
  status where no lead stands in the way, and manage companies and accounts. Treat it as full control of the
  business data.
- **The database owner** (hosting dashboard, direct database password): can switch off or bypass any protection
  and rewrite history. Nothing in the app can prevent this.

## Matching and delivered leads (approved and built December 28, 2026)

- The database checks, under a lock on the lead: qualified and not incorrect, county live, no duplicate conflict,
  fewer than three companies, not already this company, company onboarded and not blocked, serves the county, does
  the specialty, subscription active or in grace, and reports left this period (two, plus a top-up while short of
  six).
- A delivered lead **may be reopened** to fix it. Companies that received it keep their copy as sent. No new company
  can get it until it is qualified again. It can't be moved to Early Watch or Not relevant.
- A permit correction that returns a delivered lead to research is treated the same way. It stops counting only if
  an admin marks it incorrect, which can be done while it is back in research.
- A delivered lead marked incorrect stays incorrect. It can't be deleted or taken back from a company.
- An unsent assignment is removed automatically, with the reason recorded, when the lead is reopened, returned by a
  correction or marked incorrect, or the company is blocked or drops that county or specialty.
- Admins can't create or change subscriptions. The server key and the database owner can.

## Customer leads (M12)

- A customer sees only leads **sent** to their own company, as they were when sent. Assigned but unsent leads are
  invisible. Customers have no access to the lead or assignment tables; one function returns their own copies.
- The copy holds verified contacts only. It never names who assigned it, other companies, or why a lead was marked
  incorrect.
- **A sent lead later marked incorrect stays visible** (approved December 28, 2026). It is labelled Incorrect, says
  it no longer counts toward the guarantee, gives no reason, has no Call or Email action, and keeps the copy as sent.
  Blocked companies keep this access too.
- "Ask for" is labelled Reviewed, not Verified as in the design: no separate verification of the title is recorded.
- The Overview screen is M16; for now it links to the leads.

## Outreach status, notes and disputes (M13)

Approved by the owner on December 28, 2026:

- A company that cancelled or stopped paying **keeps access** to leads already sent to it, and can still record
  outcomes on them, the same as a blocked company.
- Admins see a company's **statuses, not its notes**.
- The customer is told **Confirmed** or **Not upheld**, with a short message the admin writes for them.

As built:

- Each company has its own status, notes and dispute for a lead. Companies sharing a lead never see each other's.
- Status starts at Not contacted. Every change is kept, and Undo is one more change. A save names the status it
  replaces, so an old page can't overwrite a newer one.
- Notes are private to the company. No admin policy reads them. The server key and the database owner still can; see
  "Where the database's protections stop".
- A dispute is accepted through day 14 after delivery (New York). One per company and lead, decided once. A lead
  already marked incorrect can't be disputed.
- A confirmed dispute stops the lead counting **for that company only**. Marking it incorrect for everyone is a
  separate admin action.

Also confirmed by the owner on December 28, 2026:

- A confirmed dispute disables Call and Email on that company's copy.
- One dispute per company per lead. The customer can't withdraw or reopen it.
- Notes are add-only. Customers can't edit or delete them.
- The Contact column stays hidden on the customer Leads table at tablet width.
- Disputes uses the existing admin-list design.

Admins see statuses on the Matching screen and in the Disputes queue.

## Report drafting and preview (M14)

The owner approved the plan on December 28, 2026, including that **the report email carries each lead's address,
permit number and business contact**. The design's preview leaves them out; `SPEC.md` 4.7 wins.

- Each company has its own due dates: day 14 of its billing period, and two days before it ends. A top-up is due by
  the last day, only while short of six after two reports.
- A report holds every lead assigned to the company and not yet sent. A lead that no longer fits is shown as held
  back with the reason, by the same database checks that refuse an assignment. It stays assigned.
- The preview is built by `renderReportEmail` in `src/lib/reports`, which sending must use.
- Admins can add an introduction. Customers have no access to reports yet.

Also approved by the owner on December 28, 2026:

- The email includes optional lead details, each labelled from the permit, verified or estimate.
- Every report email has a plain-text version.
- The guarantee box counts leads already sent plus those in this report.

## Sending and delivery (M15)

As built:

- A send is written down first, with the exact email and the copy of each lead. The email is what the admin
  previewed; if anything changed since, nothing is sent.
- **Send times come from the database, never from a client** (required by the owner). No function accepts one.
- Leads are delivered only once Resend accepts the email, all at one instant, as the copy that was emailed.
- One unfinished send per company. The send's id is Resend's idempotency key, so a retry can't deliver twice.
- If Resend clearly refuses the first attempt, nothing is delivered and the leads are free. If in doubt, the send is
  **unconfirmed**: its leads are held, and can't be removed or set aside, until it is retried or settled.
- A retry checks eligibility again, and stops after 23 hours, because Resend forgets the key after 24.
- A new delivery problem is recorded from Resend's signed webhook. The database checks the signature, so the app
  holds no privileged key; visitors can run that one function and no other private one.
- Outside production (`VERCEL_ENV`), only addresses in `EMAIL_ALLOW_LIST` are emailed.

Approved by the owner on December 28, 2026:

- An admin can settle an unconfirmed send as sent or not sent, recording what happened and how they checked.
- **Never marked sent without evidence that Resend accepted it** (owner's rule). Each email is tagged with its send.
  "Mark as sent" needs a signed Resend notification carrying that tag; "not sent" is refused if one exists. A result
  recorded by the app needs an HMAC made with `REPORT_SENDING_SECRET`, which no signed-in user holds.
- Retries stop after 23 hours, inside Resend's 24-hour duplicate protection.
- A report counts in the billing period in which sending is confirmed.
- A bounced report still counts toward the guarantee: the leads stay in the customer's account.
- The public database function for Resend's notifications is allowed, provided it verifies the signature.

Also as built:

- A lead marked incorrect or reopened while its send is unsettled is still delivered if the send succeeds, and an
  incorrect one is labelled and doesn't count.
- Limitations kept: no alert about a bounce or an unconfirmed send, and no resend after a bounce.

## Customer overview, reports and account (M16)

As built:

- Overview: period, subscription status, four counts, the guarantee meter, recent leads and reports, next report due.
  "Contacted", "interested" (including quotes requested) and "won" count every lead ever sent.
- Reports are listed and opened from the copies that were sent. A lead later found incorrect, or with a confirmed
  dispute, is labelled. Customers still can't read send records; two functions give them their own figures.
- A report is named by its number in the billing period it was confirmed in. The design's month names and
  "reporting period" column aren't used: periods follow the signup anniversary, and research windows aren't recorded.
- Account settings: name can be changed. Email is shown, not changed.
- A report is saved as PDF through the browser's print dialog. No PDF library was added.

Decided by the owner on December 28, 2026 (overrides section 4 where they differ):

- **No report-email on/off setting.** Email stays the way reports are delivered.
- Reports are saved as PDF through the browser's print dialog.
- Customers can't change their email address until there is a secure confirmation workflow.

The Billing link in the menu leads nowhere until M17.

## Billing and subscriptions (M17)

Approved by the owner on December 28, 2026 (`docs/m17-plan.md`):

1. Billing periods start and end at Stripe's exact times. This replaces the New York calendar-day rule.
2. Seven days' grace after a failed renewal.
3. An invoice unpaid when its period ends is voided and the subscription cancelled.
4. $99 is for any company that has never paid a period.
5. Blocking a company stops its renewal. Refunds for that period are decided with M18.
6. The database takes billing records only with the app's proof. The app holds no server key.
7. A waitlisted or unfinished company can't subscribe.
8. No sales tax is collected. Ask an accountant before going live.
9. A card dispute is flagged to an admin. Nothing is automatic.
10. No real charges before M18.

As built:

- Access, the current period and the guarantee count come from `billing_periods`, one row per invoice.
- Any Stripe notification makes the app read that customer's subscriptions and invoices and record them.
- A live Stripe key is refused.
- Limitations: no alert about a new flag; the admin Billing menu item leads nowhere until M18; an admin must open a
  company to see its flags.

### Stripe test-mode verification (December 28, 2026)

**M17 passed test-mode verification. It is not approved for live payments.**

Run with Stripe's real Checkout page, billing portal and test clocks, with notifications forwarded by the Stripe CLI.
No live key was used and no real money moved.

| Scenario | Result |
|---|---|
| Subscribe | $99 charged, $150 from the next month, access on |
| Cancel in the portal | Access to the period's end, no further charge. The portal sets `cancel_at`, not `cancel_at_period_end` |
| Renewal fails | "Payment overdue", access during the grace days |
| Overdue invoice paid | Active again |
| Period ends unpaid | Invoice voided, subscription cancelled, access off |
| Subscribe again | $150, no $99 offer |
| Disputed card | Flagged to the admin |
| Admin blocks a company | Renewal stopped in Stripe |

### Stripe dashboard changes still to make

1. **Failed payments:** leave subscriptions past due after retries run out. The test account cancels them. If that
   happens before the period ends, nothing prompts the app to void the unpaid invoice, which stays payable until a
   customer opens Billing after a checkout, an admin refreshes, or the company subscribes again.
2. **Payment methods:** restrict Checkout to cards. It also offers Cash App Pay, Klarna and bank debit.
3. **Business name:** replace "New Business" in the portal with "SiteSignal".
4. **Time zone:** set the dashboard to Eastern. The portal showed an evening purchase one day later than the app,
   which uses New York dates; this setting is the likely cause, not yet confirmed.

A live account needs the same four, and its own price, coupon, portal configuration and webhook.

### Outstanding limitations

- Live payments: a live key is refused until M18 is built. No sales tax is collected; ask an accountant first.
- Not tested against Stripe: a deployed webhook address, changing a card in the portal (the overdue invoice was paid
  through the API), delayed payment methods, grace running out into the pause, and month-end billing dates. The last
  two are covered by automated tests.
- No scheduled check: a notification that never arrives is picked up only by an admin's refresh, or when the customer
  returns from Stripe.
- No alert about a new flag. (M18 lists flags on the admin Billing screen.)

## Guarantee refunds (M18)

Approved by the owner on December 28, 2026 (`docs/m18-plan.md`):

1. A blocked company's paid period that ends short is refunded.
2. So is one where the customer narrowed areas or specialties mid-period.
3. A lead can be marked incorrect at any time. More than 90 days after a period ends, it no longer changes that
   period's refund.
4. An admin can't refuse a refund that is due. Only a held one is closed by hand, with a reason and a reference.
5. A failed refund isn't retried on its own. An admin retries it, or records how it was paid another way.
6. The customer gets one email when a refund succeeds.
7. Finishing M18 does not allow live payments.

As built:

- What is owed is worked out when the screen is opened; nothing is scheduled.
- Held: a disputed, partly refunded or undercharged payment, or a company whose account no longer exists (added
  during the build, so such a refund can't be stuck).
- A period already refunded in full by hand in Stripe is listed as such and not refunded again.
- Refunds are recorded from what Stripe holds, on the same signed path as other billing records.

Run against Stripe test mode on December 28, 2026: a $99 refund succeeded; a pending one succeeded on Stripe's
notification; one failed after succeeding, and Stripe then refused the retry, which was recorded; a partial refund and
a disputed payment were each held. A lost answer and a double approval are covered by automated tests only.

Limitations:

- Nothing tells an admin that a refund is due, held or failed; they have to open Billing.
- No refund email has been sent for real: Resend isn't set up. An email is tried again only when that company's
  billing is next read, and no longer than 23 hours after the first try.
- Stripe doesn't return its fees, and a refund needs enough Stripe balance.
- A failed card refund often can't be retried; pay it another way and close it by hand.
- The refund log shows the latest 100 records, unfinished ones first.
- A billing period older than a company's latest 24 invoices is no longer read from Stripe.
- Each billing read now asks Stripe about every paid invoice, so it gets slower as a company's history grows (at most
  24 invoices).

## County report import (M19)

Approved by the owner on December 28, 2026:

1. The county's monthly Excel report is downloaded by a person and uploaded by an admin. The app fetches nothing.
2. "Occupancy only" is its own project type.
3. Non-residential New Construction is kept.
4. The New Business List is not imported.
5. A county row that changed is flagged for an admin; the permit is never changed by an import.
6. The county's original row is kept, with its file name and import.

As built:

- Imported: commercial permits that are Issued, Finaled or have a certificate of occupancy, with work class Tenant
  Fit-Up, Alteration, Change of Use, Occupancy Only or New Construction. Data center, residential and temporary
  structures are left out. On the October and November 1–15, 2026 files that is 39 of 632 and 30 of 285 rows.
- One new table, `county_permit_records` (admins only, never rewritten). The design proposed a column on `permits`;
  flagging changes needed a table.
- Each row is compared with the last county row seen for that permit. A permit with none, such as one typed by hand,
  is compared on address, city, project type, issue date, applicant and description.
- A file already imported raises no new flags. A removed permit is not recreated by a county import.
- `read-excel-file` is pinned at 9.3.30.

Limitations:

- A county import can't bring back a removed permit. Add it by hand or by CSV. (CSV import still allows re-importing
  removed permits, as before.)
- "Mark reviewed" only closes the flag. To apply a change, edit or correct the permit.
- A later report that moves a permit from Issued to Finaled is flagged, so full-month files may raise routine flags.
- Only rows kept or matched are stored, not the whole file. A change to a permit that drops out of the county's
  reports altogether can't be seen.
- The county gives no phone, email, contact role or business type. The applicant is often a contractor.
- The county publishes no format guarantee. A renamed or missing column refuses the whole file.

Tested with the county's October and November 1–15, 2026 files on a throwaway database (December 29, 2026):

- Preview, then import: 39 and 30 rows, the expected numbers, with permit numbers matching a separate reading of the
  files. No failed rows.
- Uploading both files again imported nothing and added no records.
- Imported permits were visible to admins only. A made-up county row reached a customer only after it was qualified,
  matched and sent. No real business was qualified, since that needs a contact someone has verified.
- The county has published no revision to test against, so change detection was tested with an edited copy of the
  October file. The changes were flagged, the permits were left alone, the first county row was kept, and a removed
  permit was not recreated.
- Found and fixed: the county file encodes some line breaks twice, so the stored original row kept a stray carriage
  return.
- A real permit meets three of the nine requirements as imported (project type, issue date, permit number). The
  researcher still has to confirm that the business is at the county's address.

Uploading (changed December 29, 2026, after the owner tried it):

- County report is the first choice on the import screen; CSV is at `/admin/permits/import?type=csv`.
- Several county files can be chosen at once. They are checked and imported one at a time, in file name order, so
  name them so that earlier months sort first. A file that can't be read is named and the others carry on.
- The preview counts a permit that is in two chosen files once, and foresees a differing second row as a change.
  A permit that a later file would leave out (for example a new status) is only found when importing.
- With all eleven 2026 files at once, on a disposable database, the preview said 755 and 755 were imported.

## Responsive and accessibility QA (M19)

- Every screen at 320, 390, 768 and 1440 pixels: automated accessibility rules (axe, WCAG 2.2 A and AA), sideways
  scrolling, 44px targets on phones, clipped text and keyboard focus. No findings after the fixes.
- Dialogs: focus stays inside, Escape closes, focus returns, and they fit at 390 and 1440. Checked: block, not
  relevant, Early Watch, log out, report a problem, confirm and reject a dispute, send report, approve refund, close
  by hand.
- Fixed: sideways scrolling on admin screens at 320px, a clipped section picker and authority name, a date field with
  no focus ring, invalid description lists, a skipped heading level, checkbox and button labels, and small targets.
- The sweep was run by hand in Chromium and is not part of the test suite. Empty and error states were not audited
  separately. Safari, Firefox, real phones and screen readers are untested.

## Permit classification (M20)

Approved by the owner on December 29, 2026:

1. Classification is worked out when an admin views it, not stored. No migration.
2. Permits for business types not served are excluded but stay one filter away. The served types are unchanged.
3. The owner uploads the county files to see real permits; nothing was loaded into their database.

As built:

- Every permit is Relevant, Potentially relevant, Insufficient information or Excluded, with a confidence, an
  explanation that separates what the permit says from what is assumed, and what is missing.
- Permits that aren't excluded have a score from 0 to 100. It only orders the research queue. Cost, applicant and age
  aren't scored.
- The research queue sorts by score and hides excluded permits that nobody has started on. A panel on the research and
  permit pages explains each. "Permit summary" counts them by month, project type and reason.
- The rules are in `src/lib/permits/classify.ts`. Change them there, with their tests.
- Classification writes nothing. It never changes research status, qualifies a lead or counts toward the guarantee,
  and customers see none of it.
- On the October and November 1–15, 2026 county files: 3 relevant, 12 potentially relevant, 9 insufficient and 45
  excluded. So 24 permits are **research candidates, not qualified leads**. None has been researched or qualified.

Limitations:

- **The rules are provisional.** They have not been validated against outcomes reviewed by anyone independent. They
  were written while looking at those 69 permits, so no accuracy is known.
- It matches words, and will misread some descriptions.
- No history of past scores, and no way to override a class.
- Every view classifies all the permits it covers. That is fine for thousands; far more would call for storing
  results.

## Business identification (M21)

Approved by the owner on December 29, 2026:

1. An occupant identity can't be confirmed without at least one outside source naming the business at the physical
   address.
2. The County New Business List is left out. Revisit it after checking reuse permission.
3. Four tables: `businesses`, `business_candidates`, `candidate_evidence`, `identity_events`.
4. Merging must never merge separate physical locations or leads. Each location stays its own opportunity. Merges can
   be undone and keep the whole history.

As built:

- A "Business identity" panel on the research screen: possible names with why each is suggested, candidates with role,
  evidence and support level, and confirm, needs research, reject and add. "Use this name" fills the business name
  only; the address is still confirmed as before.
- Suggestions come from the permit description, the county's company column, and businesses and leads already at that
  location. They are worked out when viewed. Personal names are not used, and no applicant is called the occupant.
- For an occupant the database requires an outside source naming the current address, and the unit if there is one, or
  two kinds of source naming the address. Correcting a permit's address sends confirmed identities back to "needs
  research".
- "Identity review" (`/admin/research/identities`) lists candidates awaiting a decision, possible duplicates and merges
  that can be undone. Nothing merges by itself. A merge sets one pointer on a business; permits, candidates and leads
  don't move.
- Evidence and history can't be edited or deleted. Only admins can read any of it. The app fetches nothing from other
  sites and uses no AI or paid service.
- Identification changes no lead, qualification requirement, guarantee count, billing record or delivered report.
- Code: `src/lib/identity/`, migration `20261229180000_business_identity.sql`.

Limitations recorded at closure (December 29, 2026):

1. **Not tried on real permits.** How often a name is suggested, and how long research takes, are unmeasured. Most
   county permits name no occupant, so someone still has to look.
2. **Another name for a business gets past the lead duplicate check.** The check compares names, so one business
   entered under two names can have two leads at one location. The identity review warns only after the two records
   are merged, and "Use this name" is hidden where a lead already exists, but typing the other name by hand is not
   blocked.
3. **Evidence links are recorded, not verified.** The app doesn't open or check them. Confirming records an admin's
   judgement.
4. **Business names and evidence can't be edited or withdrawn.** A business's legal name, trade names and website can
   be changed; its name can't, and it can't be deleted. For wrong evidence, add newer evidence or reject the candidate.

**Required before larger-scale lead creation: fix limitation 2.** Until then, don't rely on the system to prevent
duplicate leads under different names. The fix is not designed or approved, and closing M21 changed no lead or
qualification behaviour.

Smaller limits:

- Suggestions match words and will miss or misread names. Similar but not identical names are not offered as
  duplicates.
- The identity review shows the oldest 200 candidates awaiting a decision, and the app reads up to 1,000 businesses.
- The panel is about the permit being viewed, not every permit of a lead.

## Contact research (M22)

Approved by the owner on December 29, 2026. The plan recommended a trial on real permits first; the owner chose to
build now.

1. Human verification stays on the lead. M22 adds no second way to verify.
2. "Asked not to be contacted" is recorded and warned about. It does not block distribution.
3. Names and job titles of people are stored, from business-published sources.
4. The alternate-name duplicate gap is fixed after M22, as its own milestone, before larger-scale lead creation.

As built:

- A "Contacts" section under a business confirmed as occupant or owner: phones, emails and people, each with its
  sources (kind, link, date seen), and lookup links the admin opens. The app fetches nothing and uses no paid service.
- Statuses: Discovered, Source-supported, Needs review, Human verified, Out of date, Rejected, Do not contact.
  "Human verified" appears only when a lead at the same location holds that value as verified. It never carries to
  another site, and a person is never "verified".
- A detail needs review when an admin flags it, it didn't work on a lead, the permit's address was corrected, or nobody
  has seen it for 180 days. A flag stays until an admin changes it, with a reason.
- "Use on lead" fills the lead form's phone or email and source link as not checked. The admin verifies as before.
- "Contact queue" (`/admin/research/contacts`) lists confirmed businesses not yet searched or due again. "Nothing
  found" brings a business back after 90 days.
- "Erase" removes a detail, or a person with their direct phone and email, including the sources. The history keeps
  who did it and when, and holds no names or numbers.
- Admin only. No lead, qualification requirement, guarantee count, billing record or delivered report is changed.
- Code: `src/lib/contacts/`, migration `20261229190000_contact_research.sql`.

Limitations recorded at closure (December 29, 2026):

1. **No real-business research trial has been done.** How often a website, phone, email or person can be found, and how
   long it takes, are unmeasured.
2. **Erasing doesn't remove copies.** A name or number already saved on a lead, or in a delivered report, stays there.
3. **"Do not contact" warns but doesn't prevent delivery.** A lead holding that number can still be matched and
   delivered.
4. **The alternate-name duplicate gap is unresolved and must be fixed before larger-scale lead creation** (see
   "Business identification (M21)"). M22's warning for the same number under another name looks only at leads at that
   location and doesn't close it.

**Requirement for any future outreach: enforce do-not-contact before sending.** Nothing may send or call until this is
built and tested. Today's flag is not enough to enforce from:

- It marks one recorded contact. The same value recorded for another business, or for one location only, isn't marked,
  and flagging a person doesn't flag their direct phone or email. Enforcement has to match on the value itself.
- Erasing a flagged contact removes the value, so the refusal is lost and the value can be added again. Enforcement
  needs a suppression record that survives erasure.

How to build it is not designed or approved.

Smaller limits:

- Source links are recorded, not opened or checked. "Source-supported" reflects what the admin said the source shows.
- Verification is read from the lead as it is now. The app records no separate date or history for it here.
- A contact's value can't be edited: reject it and add the right one. To bring back an erased detail, add it again.
- The contact queue reads up to 1,000 confirmed places and 5,000 contacts.
- Which contact fields the federal provider registry publishes, and any limits on its use by program, were not
  confirmed. The app only links to its search page.

## Work queue: qualification and matching (M23)

Built December 29, 2026. It reduces the clicking between research and delivery. It changes none of the nine
requirements, who may receive a lead, billing, the guarantee or anything already delivered.

**Qualification.** `/admin/queue` works out, each time it is opened, which of the nine each researched lead lacks
(with the same database function that enforces them) and shows what backs each one, with who confirmed it and when.
Nothing is stored, so there is no result to go stale. **Nothing qualifies by itself**: "Approve as qualified" is an
admin's decision, recorded in the lead's history. An approval is refused if the lead or any of its permits changed
since the page was drawn, or if a concern is waiting.

Each lead is in one list:

| List | Meaning |
|---|---|
| Needs review | A duplicate, or research contradicts the lead. |
| Ready to approve | All nine met, not yet approved. |
| Waiting for companies | Qualified with a spot open. |
| Missing information | Not all nine met. |

**Which facts still need a person.** The permit supplies project type, issue date and permit number (and the address
text). A person must still supply or confirm: the business name and type, that it is at the address, the reason and
its evidence, a phone verified by a call or an email verified by a reply, and a job title to ask for. An M20 score, an
M21 confirmed identity and an M22 recorded contact count toward none of these.

**Concerns.** Each is worked out from current research:

- Identity research rejected this business at the permit, or confirmed a different occupant there.
- Another lead at the location may be the same business under another of its recorded names.
- A contact the lead relies on is flagged (including "do not contact") or was erased.
- The county file has a newer row nobody has reviewed.

"Mark checked" needs a note, is recorded with who and when, and lasts until the facts behind it change. A concern
holds back the queue's Approve and Assign buttons only. It does not change the nine, remove an assignment or stop a
report: the Qualify button on the research screen and Assign on the Matching screen work as before, with the concern
shown beside them. "Do not contact" still doesn't prevent delivery.

**Matching.** For each open lead the queue lists the eligible companies to suggest, the others with the reason each
can't have it, and one button that assigns the suggested ones together or not at all. Each assignment goes through the
same database check and lock as before (county served and live, specialty, subscription, three at most, the period's
reports not all sent). Suggestions are ordered by fewest leads sent and waiting this period, then fewest days left, then
name. That order is a suggestion chosen to help the six-lead guarantee, not a rule; the Matching screen allows any
eligible company.

**What happens when something changes.**

| Change | Effect |
|---|---|
| Permit corrected | As before: an address or city change clears the address confirmation and contact checks; a description or project type change clears evidence that rested on the permit. A qualified lead that no longer passes returns to research. |
| Permit removed | Only a New permit can be removed, so no qualified lead is affected. |
| Business rejected or merged, contact flagged or erased, newer county row | Concern to review. Qualification, assignments and delivered reports unchanged. |
| Service area, specialty or block | As before: unsent assignments that no longer fit are removed, with the reason. |
| Subscription lapsed or past due | As before: nothing removed; the company isn't eligible and sending is held. |
| Anything, for a lead already delivered | The delivered copy never changes. Corrections and disputes work as before. |

Code: `src/lib/review/`, `src/app/admin/queue/`, migration `20261229200000_qualification_review.sql`.

Manual work that remains: all research and verification above, approving each lead, checking concerns, assigning, and
reviewing and sending reports.

Limitations:

1. **Not tried on real businesses**, and no real lead is researched or qualified.
2. **The alternate-name duplicate gap is narrowed, not closed.** The new concern sees it only when both names are
   recorded on one business (or merged businesses), and it doesn't stop the research screen qualifying the lead. It
   must still be fixed before larger-scale lead creation.
3. The queue is worked out in full on each visit. It suits one operator with hundreds of leads; it has not been
   measured with thousands, and every qualified lead with an open spot is checked against every company.
4. Old qualified leads with open spots stay in "Waiting for companies" for good. There is no way to retire one.
5. Qualifying and assigning are done one lead at a time; there is no bulk action.
6. A concern raised by erasing a contact stays until checked, even if the lead's contact is changed afterwards.
7. Someone with the database owner's credentials can bypass these protections, as with all others.

**Required before any outreach is sent: a persistent suppression system.** The "do not contact" flag sits on one
contact record and is lost when that record is erased, so it is not enough. Suppression must:

- Store normalized suppressed values independently of contact records.
- Survive erasure and editing of contacts.
- Refuse the same phone or email recorded through any other contact record or lead.
- Be checked immediately before every send and every scheduled follow-up.
- Have access controls, and keep no more personal data than it needs.

Not designed or built.

**Verification (December 29, 2026):** typecheck, lint and production build clean; 371 unit, 26 database (pgTAP),
960 integration and 146 browser tests passed; secret scan found nothing. The accessibility sweep made 184 screen
visits and 22 dialog checks with no findings. Two cosmetic fixes to the queue (a doubled full stop, the warning box
on phones) came after the sweep; the other checks were rerun after them.

**Test reliability, found during M23.** Database tests sometimes passed the 5-second default when 22 files ran together
on a busy machine (alone they take under a second; the longest in parallel took 4.2). The database tests' limit is now
20 seconds. The browser test `matching.spec.ts` "a sent lead can be fixed…" failed once in M22 and once here; here the
cause was a slow lookup added by M23 (370 ms per lead), fixed before delivery. The M22 failure happened while the
accessibility sweep was running alongside, and its cause was not established.

## Automatic report delivery (M24)

**What it does.** `vercel.json` calls `/api/cron/reports` at 13:00 and 21:00 UTC. When delivery is on, each run
(1) tries its own unconfirmed sends again, then (2) sends each report that is due. Nobody needs to be signed in.

**Who is due.** A customer who is not blocked or paused, whose subscription is active or in grace, with a billed
period, whose next report date (day 14, then two days before the end, then a top-up while short of six) has
arrived, with no unsettled send and no automatic report already sent today. Lead eligibility, snapshots and counts
are exactly those of a send by hand (M15): a lead that no longer qualifies is left out, a delivered one is never
sent again.

**Delivery and retries.**

- A report is written down before the email leaves, and its id is Resend's idempotency key.
- No clear answer: up to three attempts within the run, then again on later runs for 23 hours, at most six in all.
  After that it is an unconfirmed send for an admin to settle, as before.
- Refused by Resend: nothing is delivered and the leads are free. A later run prepares it again. After three
  refusals for one report the job stops until an admin presses "Try automatically again".
- A report counts as sent only when Resend accepts it. Bounces arrive by the existing webhook; the customer is
  told the email didn't reach them and reads the report in their account.
- Two runs at once, a repeated run, or an admin sending by hand cannot produce a second report: one run at a time,
  row locks, one open send per company, and one report per company, period and number.

**Admin.** Reports screen: on/off with a reason, next run, last run, last run without errors, what the last run did
for each customer, recent reports with their delivery status. Customer report screen: pause or resume with a reason,
the last outcome, and the retry button. Changes are recorded in `report_automation_events` with who, when and why.

**Customer.** Reports show when they were prepared and delivered. The email links to `/reports/<key>`, which only
finds that company's own reports after sign-in.

**Changed in M25** (migration `20261229220000_pilot_hardening.sql`): every job signature now expires and covers all
of what it asks for; the job gets no company names or addresses; companies left over by a run are recorded and go
first next time; the Overview shows delivery problems; `ALERT_EMAIL` gets a count-only email when a run needs a look.

**Security boundary.** The app still holds no privileged database key. The job has no signed-in user, so seven
private database functions (`job_*`) are now executable by visitors. Each does nothing without a signature made
with `REPORT_SENDING_SECRET` that is under five minutes old. Anyone holding that secret could run them, so treat it as privileged. `supabase/tests/security.test.sql`
lists the functions visitors may run.

**Turning it on (not done).**

1. Apply migrations `20261229210000_report_automation.sql`, `20261229220000_pilot_hardening.sql` and
   `20261229230000_supply_and_erasure.sql`.
2. Set `CRON_SECRET` (16 characters or more), `NEXT_PUBLIC_APP_URL`, `RESEND_API_KEY`, `EMAIL_FROM` and
   `REPORT_SENDING_SECRET` in the host, and run `pnpm email:secrets` against that database.
3. Deploy, and check that a run appears under Reports ("Last run") while delivery is still off.
4. Send one report by hand to an address you control. Then turn delivery on.

**Limitations.**

- Never run on Vercel or against Resend; all delivery tests use a stand-in mail server.
- Vercel's documentation says Hobby runs a job at most once a day, anywhere within the hour, and that runs can be
  missed or repeated and are not retried. Two daily entries for one path should be allowed but is not stated.
  Vercel's terms limit Hobby to personal or non-commercial use, so a paid product needs Pro.
- A run starts no new customer after 40 seconds; the rest wait for the next run, longest unattended first.
- Without a watching service, nothing outside the app notices that runs have stopped. `HEARTBEAT_URL` (M26) pings
  one if you set it; the Overview shows it after 26 hours either way.
- Nothing records whether a customer has read a report.
- Signing in after following the email link lands on the usual home page, not the report.

## Business verification (M27, built; verification not done, December 29, 2026)

Not complete. [docs/m27-verification-results.md](docs/m27-verification-results.md) has the sample, results and
recommendation.

- Implemented: `/admin/verification` and one page per permit; append-only `verification_records` and
  `value_assessments` (migration `20261229240000_verification.sql`); status rules in `src/lib/verification/`;
  recorded conflicts raised in the work queue; deterministic sample script.
- Selected: 20 candidates, in a private worksheet outside the repository.
- Researched: M25 and M26 only. No new web research.
- Human verification: none. Qualified: 0. Assignable: 0.
- Manual task: an authorised adult calls or writes to each business and records the answer. Follow
  [docs/m27-verification-execution.md](docs/m27-verification-execution.md).
- Follow-up (migration `20261229250000_verification_attempts.sql`): unanswered attempts, a fixed list of roles,
  titled names refused in notes, and public sources no longer clearing a warning.
- Rehearsed in a throwaway database: the 11 county files import 755 permits and all 20 numbers queue once.
- Unchanged: guarantee, price, Stripe, billing, the nine requirements. Automatic delivery stays off. No outreach.
- Five candidates were researched online and entered as public-source records. None is verified.
- Cards now show research and conflicts, and a typed duplicate name is refused (migration
  `20261229260000_candidate_same_name.sql`). Permit BLDC-2026-016701 still has two entries for one business, left for
  the owner to join with "Same business".
- Unexplained intermittent failure, December 29: `research.spec.ts` "a draft can be completed and saved with the
  keyboard" once showed no "Draft saved." within 5 seconds in a full run. That screen was not changed. It did not
  recur in 112 repeats of the file, alone and under load. If it recurs, keep the trace before the copy is removed.
  A later full run had four more failures, all waits over 5 seconds, with the Mac at a load of about 9. All 148
  browser tests then passed on the same commit with `--workers=2`, so load is the likely cause, not proven.

## Test data in the local database (checked December 29, 2026)

- The local development database holds 1,709 test permits from milestones before M27. All are marked removed, so
  the permit list, research queue and permit summary leave them out. It holds no companies, leads, accounts,
  businesses or verification records.
- A test run on December 29 during M27 had written 118 rows here, across 32 tables. After a backup to
  `~/sitesignal-pilot/backups/before-m27-cleanup.sql`, exactly those rows were deleted. Supabase's own sign-in log
  keeps a few entries for that run's test accounts.
- Integration and browser tests now refuse to run unless the database is marked disposable.
- Removed permits can still be opened by their address, and 127 test imports show under Past imports.
- No hosted database or deployment is connected, and no migration or seed file inserts permits. Nothing in the
  project copies local rows anywhere. Someone with the database password could still copy them by hand.
- A production database must be built from the migrations only, never from a copy of a development one.

## Delivered leads

- The guarantee counts delivered assignments, leaving out incorrect leads and that company's confirmed disputes
  (`private.period_progress`).
- An open dispute must hold back a refund decision where the outcome could change it. (M18)
- **Blocked companies keep access to delivered leads** (approved December 28, 2026). They can view them, record
  outcomes (M13) and dispute within the usual 14 days (M13). They get no new assignments or reports, and still see
  the "on hold" notice. Cutting off access, if ever needed, is to be a separate action, not part of blocking.

## Permits

- Issuing authorities are a fixed list of building-permit authorities. Town zoning offices are not listed. Loudoun
  County Department of Building and Development is the only active one. (Built.)
- Issue dates before January 1, 2000 are refused. (Built.)
- Imports are recorded. Imported permits still New can be removed with a reason; nothing is deleted. (Built.)

## Accounts

- Registration takes the email only. Name, company and password are set after the address is confirmed. (Built.)
- A manual company status change can only block service, never override subscription or eligibility rules, and
  records who, when and why. (Built in M10: admins can only block and unblock. **M11 and M15 must hold back leads
  and reports from a blocked company.**)

## Companies (approved and built December 28, 2026)

- After account setup a company onboards: at least one covered county, or a waitlist entry, and at least one
  specialty. Website, phone and employee count (1–5, 6–15, 16–30, 31 or more) are optional. Size blocks nobody.
  Existing accounts without these are sent to onboarding at their next visit.
- A county that isn't covered can only be waited for. It is never a service area.
- Status is worked out, not stored: Blocked, Setup incomplete, Waitlist, No subscription. M17 added the
  subscription states.
- Customers own their profile, areas and specialties. A blocked customer can sign in and change settings, and sees
  that the account is on hold without the reason.
- Account settings (name; email shown only) was built in M16.

**Not decided. Ask the owner before M18:**

- Can a customer narrow areas or specialties in the middle of a period and still get the guarantee refund?
- Does a period in which an admin blocked a paying customer qualify for a refund?

## Open business risk: lead supply (recorded December 28, 2026)

- Six qualified leads per customer per month is **not demonstrated**. No Loudoun lead has been verified by contact.
  See `docs/lead-supply-pilot.md` and `docs/pilot/identification-experiment.md`.
- The owner chose to skip the remaining validation (the calls and the rest of the experiment) and to build M8.
- The guarantee, the nine requirements and the target customer are unchanged.
- Until supply is shown, the exposure is a full refund for every period that ends short of six.

## Still required before launch

- Before any outreach is sent: a persistent suppression system (see "Work queue: qualification and matching (M23)").
- Before larger-scale lead creation: close the alternate-name duplicate gap (see "Business identification (M21)").
- The registration test on hosted Supabase (`docs/hosted-registration-test.md`). Not yet run.
- A verified email domain and Resend configuration.
- Before automatic delivery: the steps under "Automatic report delivery (M24)".
- Vercel Pro (Hobby is non-commercial), and preferably Supabase Pro (Free pauses and has no backups).
- The four decisions in `docs/m25-pilot-readiness.md`: the guarantee, pilot access, do-not-contact and erased copies.

## Pipeline (M29)

- `scripts/pipeline-run.mjs`: collect, research, evaluate, match, reports. Three attempts a stage; a failure is
  recorded and the rest still run; exit 1. One run at a time; an unfinished one stops counting after two hours.
- Options: `--remote`, `--schedule`. Settings: `PIPELINE_DAYS` (180), `PIPELINE_REPORTS_URL` with `CRON_SECRET`
  (only if the host has no report schedule), `HEARTBEAT_URL`, `RESEARCH_CACHE`. `COUNTY_SERVICE_URL` is for tests
  and accepts only this machine.
- Code: `src/lib/pipeline/`, screen `/admin/operations`, workflow `.github/workflows/pipeline.yml`.
- Migration `20261229280000_pipeline.sql`: run records, the matching switch, `auto_assign`, and collection through the
  existing county import. `lead_assignments.assigned_by` may now be empty (automatic). Apply before deployment.
- The county service is the county's, undocumented for this use and could change. A changed or empty answer fails the
  stage; it is never recorded as "no new permits".
- Description rules replace the missing structure type (`county-service.ts`). Review them if apartments appear.
- Results, costs and the open policy decision: `docs/m29-results.md`.

## Automated research (M28)

- Run `pnpm research:run` after importing permits, and monthly. Options: `--skip-download`, `--force` (accept a source
  that shrank by over a fifth), `--remote` (a database that is not on this machine). Downloads go to `.research/`,
  which is ignored by git.
- Code: `src/lib/enrichment/` (rules), `scripts/research-run.mjs`, screens under `/admin/auto-research`.
- Migration `20261229270000_automated_research.sql`: four admin-only tables written through two functions, plus a
  trigger that drops erased and do-not-contact numbers. Apply it before any deployment.
- A run proposes candidates, which are permanent like any other: reject the wrong ones.
- "Research again" on the screen reuses the loaded listings. Only listings near permits on file at load time are
  stored, so run the command again after importing new permits.
- The county is fixed to Loudoun in the script (bounding box and ZIP codes). Adding one is a deliberate change.
- Not checked: the NPPES API's terms page would not load. No person has reviewed the matches.

## Supply (M30)

See `docs/m30-supply-expansion-results.md`. Loudoun business accounts are the third research source (`src/lib/enrichment/county-accounts.ts`, rules m30.1). Measured: 0 qualified leads, 7 locations worth a call in about six months. Open for the owner: call those 7 and resolve the 12 conflicts; ask Loudoun and Fairfax in writing about commercial use; decide whether to keep selling a six-lead guarantee.
If browser waits time out on this Mac, check its load and run `playwright test --workers=2`.

## Automation (M31)

- `docs/m31-launch-readiness.md` (verdict, scorecard, what is off) and `docs/source-permissions.md`.
- New: `src/lib/research/`, `src/lib/operations/`, `src/lib/review/auto-approval.ts`, `src/lib/enrichment/website.ts`, `scripts/watchdog.mjs`; migration `20261230000000`. Apply it before any deployment.
- The alternate-name duplicate protection already refuses qualification with an admin override; do not turn it into a hard duplicate, which removes the override and was slow.
- Open: written data permissions, the guarantee decision, real calls, hosting.

## Lead supply validation (M32)

Desk research only, no code change. Of the 7 "worth a call" locations the desk evidence supports 2 (one weakly), leaves 1 uncertain and rules out 4; nothing is verified and nobody was contacted; capacity supports no customer yet. Next software task, not done: send "Outdated" occupancy to exceptions, not calls. See `docs/m32-lead-supply-validation.md`; permission letters are drafted, not sent.

## Research accuracy (M33)

Outdated evidence and pet or animal businesses filed as medical now go to review, not the call list; "worship" permits are excluded; a business website must name the permit's town. On the M32 sample: calls 7 to 3, review 11 to 14, rejected 98 to 99, qualified 0. The rules were fitted to those cases, so this is not an accuracy figure. See `docs/m33-results.md`. Next is validating a broader niche and lead supply, not more features.

County and category research: Fairfax is the county to add if it gives written permission; Prince William has no usable source; Arlington is restricted and has no addresses. Of 65 locations excluded by business type, childcare and schools, fitness, and personal care and wellness deserve a test. Nothing was added. See `docs/m33-county-and-category-supply.md`.

## Demand and Fairfax (M34)

Documents only. Demand is unmeasured: no interview has happened. Interview guide and blank results template are ready, a Fairfax permission draft is ready and not sent, and supply needed is max(6, 2 x customers) qualified leads a month against 0 today. Viability cannot be concluded yet. Next: run the interviews and the 3 calls, send the requests; no new features. See `docs/m34-customer-demand-validation.md`.
