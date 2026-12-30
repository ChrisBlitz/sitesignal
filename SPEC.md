
# SPEC.md — Commercial Cleaning Lead Intelligence

**Version:** 1.0  
**Status:** Pre-validation / MVP specification  
**Product:** Permit-based commercial cleaning lead generation  
**Initial market:** Loudoun County, Virginia

---

# 1. Product Overview

## 1.1 Elevator Pitch

A B2B lead intelligence platform that helps small commercial cleaning companies discover businesses opening or remodeling commercial spaces.

The platform uses public building permit records to identify commercial projects, researches the businesses associated with those projects, verifies business contact information, and delivers qualified sales prospects to local cleaning companies.

Customers receive two email reports per month containing relevant businesses they can contact about potential cleaning contracts.

## 1.2 Problem

Small commercial cleaning companies frequently rely on:
- Referrals.
- Networking.
- Existing relationships.
- Random cold calling.
- Manual internet research.

Many smaller operators lack dedicated sales teams and don't have the time to monitor building permits, identify incoming businesses, and research their contact information.

Consequently, they may miss opportunities to approach businesses before or around the time they establish operations in a new space.

## 1.3 Solution

Transform public building permits into researched business prospects.

The platform:

1. Collects commercial building permit records.
2. Identifies relevant projects.
3. Researches the actual business associated with each project.
4. Finds a working business contact.
5. Explains why the business may need commercial cleaning.
6. Matches the opportunity to appropriate cleaning companies.
7. Delivers qualified prospects through email and a customer dashboard.

The platform sells researched opportunities, not raw permit data.

## 1.4 Core Value Proposition

**Better-targeted sales prospects instead of randomly cold-calling offices.**

Secondary benefit: Saving owners time on prospect research.

Early access to businesses is a potential advantage, not a guaranteed benefit.

The platform must never claim that a business is actively looking for cleaning services unless that information has been independently verified.

---

# 2. Target Customer

## 2.1 Primary Customer

Commercial cleaning companies that:

- Have approximately 5–20 employees.
- Clean commercial offices and/or medical spaces.
- Serve Loudoun County, Virginia.
- Have an owner who personally handles sales.
- Want additional recurring commercial cleaning contracts.

## 2.2 Excluded Customers

Do not initially target:

- Residential cleaning companies.
- Solo cleaning operators.
- Large commercial cleaning companies with dedicated sales departments.
- Companies that do not serve the geographic area of the prospect.

## 2.3 Customer Roles

### Company Owner

The primary customer.

Can:
- Register and manage an account.
- Configure service areas.
- Select cleaning specialties.
- View assigned prospects.
- Download and view reports.
- Track outreach outcomes.
- Manage subscription and billing.

### Platform Administrator

The internal operator.

Can:
- Import permits.
- Research businesses.
- Create and qualify leads.
- Verify contacts.
- Match prospects to customers.
- Generate reports.
- Send reports.
- Monitor customer accounts.
- Manage billing credits.

---

# 3. Technology Stack

Use the following stack throughout the MVP.

| Layer | Technology |
|---|---|
| Framework | Next.js App Router |
| Language | TypeScript |
| Styling | Tailwind CSS |
| Components | shadcn/ui |
| Icons | Lucide React |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth |
| Security | Supabase RLS |
| Payments | Stripe |
| Email | Resend |
| Validation | Zod |
| Forms | React Hook Form |
| Unit testing | Vitest |
| E2E testing | Playwright |
| Hosting | Vercel |
| Package manager | pnpm |

Use stable, compatible versions.

Do not introduce alternative frameworks or unnecessary services.

---

# 4. Product Features

## 4.1 Authentication

Customers must be able to:

- Register.
- Log in.
- Log out.
- Reset passwords.
- Manage account information.

Use Supabase Auth.

Every customer must belong to an organization.

## 4.2 Organization Setup

During onboarding, collect:

- Company name.
- Company website.
- Business phone.
- Approximate employee count.
- Geographic service areas.
- Cleaning specialties.

Initial cleaning specialties:

- General office cleaning.
- Medical office cleaning.

Initial geographic coverage:

- Loudoun County, Virginia.

Fairfax County must not be automatically enabled.

Customers may select additional service areas only when those areas are supported by the platform.

## 4.3 Permit Intake

Administrators need a way to add public building permit records.

Initial methods:

- Manual permit entry.
- CSV import.
- Upload of the county's monthly Excel permit report (added December 28, 2026; M19, complete). A person downloads the
  file; the app does not fetch it. Several reports can be chosen at once (December 29, 2026). A county row that differs from what is held is flagged for review and never overwrites a permit.

Permits are classified and scored by fixed rules to order research (added December 29, 2026; M20, complete). The
rules are provisional and not yet validated against independently reviewed outcomes. It is not
qualification: nothing is stored, and no score counts toward the guarantee. See `handoff.md`. M26 corrected three
rules and added a research order and next step, which are not qualification either. Supply measured over January to
November 2026 does not support the six-lead guarantee (`docs/m26-lead-supply-analysis.md`); the guarantee is
unchanged until the owner decides.

Administrators can record which business occupies a permit's address, with evidence (added December 29, 2026; M21).
An occupant cannot be confirmed without a source other than the permit naming the business at that address. One
business may have several locations; each stays a separate lead opportunity. This is admin only and is not
qualification: it verifies no contact and counts toward nothing. See `handoff.md`.

For a confirmed business, administrators can record phones, emails and contact people with the source of each (added
December 29, 2026; M22, complete). A found detail is not verified. Verification remains the lead's: a real human response
confirming the business identity and location. No outreach is sent. "Do not contact" currently warns the
administrator only; any future outreach must enforce it before sending. See `handoff.md`.

Do not assume automated access to county permit databases is available or permitted.

### Automatic collection and matching (M29)

Requested by the owner on December 29, 2026.

- Permits are collected daily from Loudoun County's public map service (LandMARC Permits Issued), which needs no
  login. The county's website file list is not read: it loads through an area its robots rules close.
- The service holds permits in "Issued" status and no structure type or applicant. The monthly spreadsheet upload
  stays as the fuller record. Collected rows follow the same import rules; a change is flagged, never applied.
- Automatic matching is **off until an administrator turns it on**. It assigns a qualified lead only when every
  eligible company fits in its open spots; otherwise an administrator chooses. Every other distribution rule holds.
- Qualification is unchanged. The pipeline reports how far each permit gets and never qualifies one.

Each permit must contain:

- Permit number.
- Issuing authority.
- Issue date.
- Property address.
- County.
- Project description.
- Project type.
- Original source URL.
- Import date.

Prevent duplicate permit records using the issuing authority and permit number.

## 4.4 Lead Research

Administrators research each relevant permit to identify the actual business associated with the commercial project.

Each researched lead must contain:

### Mandatory Information

| Field | Requirement |
|---|---|
| Business name | Required |
| Property address | Required |
| Project type | Required |
| Business type | Required |
| Permit issue date | Required |
| Working business phone or email | At least one |
| Contact role | Required |
| Cleaning opportunity rationale | Required |
| Source permit number | Required |

The contact role identifies who the customer should ask for.

Examples:
- Office manager.
- Practice manager.
- Property manager.
- Business owner.

### Optional Information

Include when available:

- Named decision-maker.
- Direct business email.
- Square footage.
- Project cost.
- Estimated opening window.
- Builder contact.
- Property manager contact.

Missing optional information must display as "Not found."

Estimated opening dates must always be labeled as estimates.

Never invent missing information.

### Automated research (M28)

Approved by the owner on December 29, 2026. Research from public listings, with no AI and no paid service.

- Sources: Overture Maps places and the NPPES registry, downloaded by `pnpm research:run`. Only listings in the
  building of a permit on file are kept. Attribution is shown with the results.
- Every candidate permit without a confirmed business is researched and graded by fixed rules: corroborated,
  location only, conflicting or unknown.
- The most automation does is list a business as **proposed**, with its sources. It never confirms a business,
  verifies a contact, records a verification, creates a lead or qualifies one.
- A published phone number or email is shown as not verified and is not stored as a contact until an admin has
  confirmed the business and chooses to record it.
- Admin only. Customers see nothing from it.

## 4.5 Lead Qualification

Every lead must have one of three statuses:

### Early Watch

The permit is potentially relevant, but the actual business has not been sufficiently identified or verified.

Early Watch records are not qualified leads.

### Qualified

All mandatory information is present and the administrator has approved the lead.

Only qualified leads can be distributed to customers.

### Disqualified

The project is irrelevant, residential, outside the supported market, or otherwise unsuitable.

Disqualified leads cannot be distributed.

### Qualification Rules

A lead cannot be marked qualified without:

1. Identified business.
2. Property address.
3. Business type.
4. Project type.
5. Permit issue date.
6. At least one working business phone or email.
7. Contact role.
8. Cleaning rationale.
9. Source permit number.

Human approval is mandatory.

The administrator has a work queue (added December 29, 2026; M23) that works out, for each researched lead, which of
the nine are met and what backs each, and lists what is ready to approve, what is missing, what needs a second look and
what is waiting for companies. It qualifies nothing by itself. See `handoff.md`.

## 4.6 Customer Matching

Match qualified leads to eligible cleaning companies.

Matching criteria:

1. Geographic service area.
2. Cleaning specialty.
3. Active customer eligibility.

Examples:

- Medical office lead → Medical cleaning companies.
- General office lead → Office cleaning companies.

### Distribution Limit

Each qualified lead may be distributed to a maximum of three distinct cleaning companies.

Additional rules:

- A company cannot receive the same lead twice.
- A company cannot receive a lead outside its service area.
- A company must have an applicable cleaning specialty.
- The distribution limit must be enforced by the database or secure server-side transaction.
- Concurrent assignments must not exceed the limit.

Lead distribution is limited, not exclusive.

The system suggests companies for a qualified lead's open spots; an administrator approves each assignment, or the daily run assigns it when automatic matching is on (M29).
Eligibility is decided by the database, the same way whether one company or several are assigned (M23).

### Before Any Outreach Is Sent

Outreach is not part of version 1. No future feature may send or call until a suppression system exists that:

- Stores normalized suppressed phone numbers and email addresses separately from contact records.
- Keeps them when a contact is edited or erased, so neither action lifts a suppression.
- Refuses the same number or address however it is recorded.
- Is checked immediately before every send and every scheduled follow-up.
- Has access controls and keeps no more personal data than suppression needs.

The "do not contact" flag on a contact record does not meet this.

Do not implement exclusive lead pricing in version 1.

## 4.7 Email Reports

Customers receive two reports per month.

Target delivery: Approximately five researched leads per report, subject to availability.

The monthly target is approximately ten leads.

Each report should include:

- Business name.
- Business type.
- Property address.
- Project type.
- Permit issue date.
- Permit number.
- Working business contact.
- Contact role.
- Cleaning opportunity rationale.
- Optional enrichment information.

Reports should be professional, concise, and easy to scan.

Approved by the owner on December 28, 2026:

- The email carries each lead's address, permit number and working business contact.
- Optional details are included, each labelled by its source: from the permit, verified with a date, or estimate.
- Every report email has a plain-text version as well as HTML.
- The guarantee figure shown while preparing a report counts leads already sent this period plus those in the report.
- The time a report counts as sent is generated by the database, never supplied by a client.
- Sending (M15, complete): a report counts as sent only with evidence that Resend accepted it. An admin may settle
  an unconfirmed send as sent or not sent, recording an explanation and how the outcome was verified; "sent"
  requires Resend's signed notification.
- Retries stop after 23 hours, inside Resend's 24-hour duplicate protection.
- A report counts toward the billing period in which sending is confirmed.
- Bounced reports still count toward the guarantee, because the leads remain in the customer's account.
- Not included: alerts about bounces or unconfirmed sends, and resending after a bounce.

Each report must clearly state that the businesses are potential opportunities and are not confirmed to be seeking cleaning services.

### Automatic delivery (M24)

Requested by the owner on December 29, 2026. It changes Flow D: with automatic delivery on, a due report is sent
without an administrator reviewing it first.

- It is **off until an administrator turns it on**, and can be paused for one customer.
- It sends only what an administrator could send by hand, through the same database rules. It adds no new way for a
  lead to qualify, be assigned or be delivered.
- Cadence is the one already documented: a report is due on day 14 of the billing period and two days before it
  ends, and a top-up by the last day only while the customer is short of six after both.
- At most one automatic report per customer per day. A report with no lead ready is not sent, and the reason is
  shown to administrators.
- The email links to the report in the customer's account; the link needs sign-in.
- Added in M25: the administrator is shown delivery problems on the Overview, and may be emailed a count of them.

### Duplicate names (M25)

A lead cannot be qualified while another lead at the same location is recorded for the same business under another
of its names, until an administrator marks that concern checked. This applies on the research screen as well as the
work queue.

### Erased contacts and shared details (M26)

- Erasing a contact also removes it from leads nothing has been sent from. A qualified lead left with no verified
  contact returns to research.
- A lead that was already sent keeps its record. It is not assigned or sent again while it holds the erased contact.
- A do-not-contact request is kept after erasure. It warns, and does not by itself block delivery.
- A lead that shares a phone or email with another lead at its location, under another name, needs an administrator's
  check before it can be qualified.

Use Resend for delivery.

Record:
- Report creation date.
- Reporting period.
- Number of qualified leads.
- Delivery status.
- Delivery timestamp.
- Associated customer.

### Business verification (M27)

Admins keep a verification list. For each permit on it, six things are recorded apart: business identity, street
address, suite or unit, occupancy, business contact and cleaning opportunity.

- Each record holds the result, method, role of the person who answered, date, source link, note, the previous
  result, and who recorded it. Records are never edited or removed.
- "Confirmed" needs a real person's answer. A website, listing or search can only support, and never replaces
  what a person recorded or clears a warning.
- An unanswered call, message or visit is recorded as an attempt. It confirms and rejects nothing.
- The role of the person who answered is chosen from a list. Notes and value judgements refuse phone numbers, email
  addresses and titled names ("Mr. X"). Not every name can be detected.
- Each thing shows as confirmed by a person, found in research, conflicting, rejected or unknown. A published
  contact shows as not verified unless a person's answer verified it on the lead.
- A card shows what was found online and what conflicts, marks a name that no person has confirmed, and never says
  no contact was found when research noted a published one.
- A business typed again under the same name ("and" or "&") on one permit is not added twice.
- Records hold no phone numbers or email addresses, and should hold no personal names.
- One status is worked out from the newest record of each thing: Not started, Researching, Business confirmed,
  Location confirmed, Contact confirmed, Opportunity confirmed, Partially confirmed, Conflicting information,
  Unable to verify, or Rejected. A record made against an earlier address no longer counts.
- A rejected or conflicting business, occupancy or suite is raised against the lead in the work queue.
- Verification never verifies a lead's contact, qualifies a lead or changes a requirement.
- A value assessment (researcher or real customer feedback) is kept apart from qualification.
- The application contacts nobody.

## 4.8 Customer Dashboard

The customer dashboard should provide:

### Overview

Display:
- Total qualified leads received this month.
- Monthly lead guarantee status.
- Recent reports.
- Recent lead activity.
- Subscription status.

### Leads

Customers can:
- View all assigned leads.
- Search by business name.
- Filter by business type.
- Filter by project type.
- Filter by status.
- View contact information.
- Open the original permit source.

### Reports

Customers can:
- View previous reports.
- View report details.
- Download reports.
- See monthly lead counts.

### Account Settings

Customers can:
- Update company information.
- Update service areas.
- Update cleaning specialties.
- Manage account preferences.

Approved by the owner on December 28, 2026 (M16, complete):

- There is no setting to turn report emails off. Email remains the delivery mechanism.
- Reports are downloaded through the browser's "Print or save as PDF".
- Customers can't change their email address until a secure confirmation workflow exists.

### Billing

Customers can:
- View their subscription.
- View billing history.
- Update payment methods.
- Cancel their subscription.
- View applied credits.

Use Stripe's customer billing portal where appropriate.

## 4.9 Lead Activity Tracking

Customers should be able to track what happens after contacting a prospect.

Available statuses:

- Not contacted.
- Contacted.
- Responded.
- Interested.
- Quote requested.
- Won.
- Lost.
- Not a fit.

Customers can add notes.

Dashboard metrics:

- Leads received.
- Leads contacted.
- Responses.
- Interested prospects.
- Quotes requested.
- Contracts won.
- Contracts lost.

Do not automatically assume a lead generated a contract.

Only customer-confirmed outcomes count as wins.

## 4.10 Monthly Lead Guarantee

The service promises at least six qualified leads per customer per billing month.

Ten is the target, not the guarantee.

| Qualified leads delivered | Billing result |
|---|---|
| 6–10+ | Normal monthly price |
| 0–5 | Full monthly credit |

The credit must equal the subscription amount charged for the affected billing period.

If the period has already been paid, issue the appropriate Stripe refund or customer credit so the affected month is effectively free.

If the period has not yet been paid, apply the credit before charging.

Prevent duplicate credits.

Additional rules:

- Only qualified leads count.
- Early Watch records do not count.
- Disqualified records do not count.
- Missing leads do not carry forward.
- Never pad reports with weak leads.
- Do not automatically expand geographic coverage.

The guarantee is based on qualified leads delivered to each individual customer, not the total number of permits collected.

## 4.11 Geographic Expansion

Initial market: Loudoun County, Virginia.

Before launch, manually research two historical full-month Loudoun permit reports.

Decision rules:

- Both months produce at least six qualified leads: launch in Loudoun only.
- Either month falls below six: investigate adding Fairfax.
- Fairfax may only be included for customers who serve Fairfax.
- If both counties together cannot support six qualified leads, reconsider the customer segment or stop.

After launch, two consecutive months below six qualified leads also trigger a geographic or customer-segment review.

---

# 5. Pricing and Subscriptions

## 5.1 Initial Pricing

| Item | Price |
|---|---:|
| First month | $99 |
| Subsequent months | $150/month |
| Reports | 2/month |
| Target leads | Approximately 10/month |
| Minimum guarantee | 6/month |
| Maximum companies per lead | 3 |

No long-term commitment.

## 5.2 Stripe

Use Stripe for:

- Checkout.
- Recurring subscriptions.
- Introductory billing.
- Payment method management.
- Subscription cancellation.
- Webhooks.
- Refunds and credits.
- Billing history.

The first subscription period costs $99.

Subsequent monthly periods cost $150.

Approved by the owner on December 28, 2026 (M17, complete): billing periods follow Stripe's exact times; seven days' grace after
a failed renewal; an invoice unpaid at its period's end is voided and the subscription cancelled; $99 is for a company
that has never paid; no sales tax is collected yet; no real charges before guarantee refunds (M18) exist.

M17 passed verification in Stripe **test mode** on December 28, 2026. It is **not approved for live payments**: live keys
are refused, and `handoff.md` lists what else is outstanding.

Guarantee refunds (M18, complete): approved rules are in `handoff.md` and `docs/m18-plan.md`. Test mode
only.

Implement the introductory pricing using an appropriate Stripe subscription schedule or equivalent supported billing mechanism.

Stripe webhooks are authoritative for subscription and payment status.

Never trust frontend payment status.

Use Stripe test mode during development.

## 5.3 Future Pricing

Potential premium offering:

Exclusive leads at $199+/month.

This is not part of the MVP.

Do not build multiple pricing tiers without approval.

---

# 6. User Flows

## Flow A: Customer Registration

1. Customer visits the marketing website.
2. Reviews the product and pricing.
3. Creates an account.
4. Enters company information.
5. Selects service areas.
6. Selects cleaning specialties.
7. Completes onboarding.
8. Proceeds to subscription checkout.
9. Completes Stripe Checkout.
10. Returns to the customer dashboard.

## Flow B: Permit Research

1. Administrator imports a permit or manually creates one.
2. Opens the permit record.
3. Reviews project details.
4. Identifies the associated business.
5. Researches a working business contact.
6. Adds the cleaning rationale.
7. Adds optional enrichment.
8. Reviews mandatory fields.
9. Marks the lead qualified, early watch, or disqualified.

## Flow C: Lead Distribution

1. Administrator opens the qualified leads queue.
2. Selects a qualified lead.
3. System finds eligible companies.
4. Matching considers service area and cleaning specialty.
5. System excludes companies that already received the lead.
6. System checks the three-company limit.
7. Administrator confirms assignment.
8. Assignments are saved.

## Flow D: Report Generation

1. Administrator selects a reporting period.
2. System retrieves assigned qualified leads.
3. System calculates each customer's monthly lead count.
4. System checks for duplicate assignments.
5. System determines guarantee eligibility.
6. Report is generated.
7. Administrator reviews the report (skipped when automatic delivery is on, see 4.7).
8. Administrator, or the scheduled job, sends the report.
9. Delivery status is recorded.

## Flow E: Monthly Credit

1. System calculates the number of qualified leads delivered during the billing period.
2. If the customer received six or more, normal billing applies.
3. If fewer than six were delivered, a full credit is created.
4. Stripe refund or customer credit is applied as appropriate.
5. Credit status is recorded.
6. Customer sees the credit in their billing dashboard.

## Flow F: Lead Tracking

1. Customer opens a lead.
2. Reviews business and permit information.
3. Contacts the business independently.
4. Updates the lead status.
5. Adds optional notes.
6. Dashboard metrics update.

## Flow G: Subscription Management

1. Customer opens billing settings.
2. Views subscription details.
3. Opens Stripe's billing portal.
4. Updates payment details or cancels.
5. Stripe sends webhook updates.
6. Application synchronizes subscription status.

---

# 7. Database Schema

Use Supabase PostgreSQL.

All primary keys should use UUIDs.

Use foreign keys, timestamps, constraints, and indexes appropriately.

## 7.1 profiles

User account information.

- id UUID PRIMARY KEY REFERENCES auth.users
- full_name TEXT
- email TEXT
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

## 7.2 organizations

Cleaning company information.

- id UUID PRIMARY KEY
- name TEXT NOT NULL
- company_size INTEGER
- website TEXT
- phone TEXT
- status TEXT
- stripe_customer_id TEXT UNIQUE
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

## 7.3 organization_members

Connects profiles to organizations.

- id UUID PRIMARY KEY
- organization_id UUID REFERENCES organizations
- user_id UUID REFERENCES profiles
- role TEXT
- created_at TIMESTAMPTZ

Unique constraint on `(organization_id, user_id)`.

Initial roles:
- owner
- member

## 7.4 organization_service_areas

- id UUID PRIMARY KEY
- organization_id UUID REFERENCES organizations
- county TEXT NOT NULL
- state TEXT NOT NULL
- created_at TIMESTAMPTZ

## 7.5 organization_specialties

- id UUID PRIMARY KEY
- organization_id UUID REFERENCES organizations
- specialty TEXT NOT NULL
- created_at TIMESTAMPTZ

Initial values:
- general_office
- medical_office

## 7.6 permits

- id UUID PRIMARY KEY
- permit_number TEXT NOT NULL
- issuing_authority TEXT NOT NULL
- issue_date DATE
- property_address TEXT
- county TEXT
- project_description TEXT
- project_type TEXT
- source_url TEXT
- imported_at TIMESTAMPTZ
- created_at TIMESTAMPTZ

Unique constraint on `(issuing_authority, permit_number)`.

## 7.7 leads

- id UUID PRIMARY KEY
- permit_id UUID REFERENCES permits
- business_name TEXT
- property_address TEXT
- business_type TEXT
- project_type TEXT
- permit_issue_date DATE
- contact_role TEXT
- cleaning_rationale TEXT
- estimated_opening_window TEXT
- square_footage INTEGER
- project_cost NUMERIC
- builder_contact TEXT
- property_manager_contact TEXT
- status TEXT
- qualified_at TIMESTAMPTZ
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

Statuses:
- early_watch
- qualified
- disqualified

A qualified lead must reference a valid permit.

## 7.8 lead_contacts

- id UUID PRIMARY KEY
- lead_id UUID REFERENCES leads
- contact_name TEXT
- job_title TEXT
- phone TEXT
- email TEXT
- contact_type TEXT
- verification_status TEXT
- verified_at TIMESTAMPTZ
- source_url TEXT
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

Verification statuses:
- unverified
- verified
- invalid

A lead must have at least one verified working business phone or email before qualification.

## 7.9 reports

- id UUID PRIMARY KEY
- organization_id UUID REFERENCES organizations
- period_start DATE
- period_end DATE
- batch_number INTEGER
- qualified_lead_count INTEGER
- status TEXT
- sent_at TIMESTAMPTZ
- delivery_status TEXT
- created_at TIMESTAMPTZ

## 7.10 lead_assignments

- id UUID PRIMARY KEY
- lead_id UUID REFERENCES leads
- organization_id UUID REFERENCES organizations
- report_id UUID REFERENCES reports
- assigned_at TIMESTAMPTZ
- created_at TIMESTAMPTZ

Unique constraint on `(lead_id, organization_id)`.

Maximum three distinct organizations per lead.

Enforce the maximum through a transaction-safe database function or equivalent secure server-side operation.

## 7.11 lead_activity

- id UUID PRIMARY KEY
- lead_assignment_id UUID REFERENCES lead_assignments
- status TEXT
- notes TEXT
- updated_by UUID REFERENCES profiles
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

Each customer must only access activity associated with their own organization.

## 7.12 subscriptions

- id UUID PRIMARY KEY
- organization_id UUID REFERENCES organizations
- stripe_subscription_id TEXT UNIQUE
- plan_name TEXT
- status TEXT
- monthly_price NUMERIC
- current_period_start TIMESTAMPTZ
- current_period_end TIMESTAMPTZ
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

## 7.13 billing_credits

- id UUID PRIMARY KEY
- organization_id UUID REFERENCES organizations
- report_period_start DATE
- report_period_end DATE
- qualified_lead_count INTEGER
- credit_amount NUMERIC
- stripe_credit_reference TEXT
- reason TEXT
- status TEXT
- created_at TIMESTAMPTZ

Enforce one guarantee credit per organization per billing period.

## 7.14 webhook_events

- id UUID PRIMARY KEY
- stripe_event_id TEXT UNIQUE NOT NULL
- event_type TEXT NOT NULL
- processing_status TEXT
- processed_at TIMESTAMPTZ
- created_at TIMESTAMPTZ

Use this table for Stripe webhook idempotency.

---

# 8. Database Security

Enable Row Level Security on all customer-accessible tables.

### Administrator

Can:
- Manage permits.
- Manage leads.
- Manage contacts.
- Qualify leads.
- Assign leads.
- Generate reports.
- Manage customers.
- Review billing.

### Customer

Can:
- View their organization.
- View their assigned leads.
- View their reports.
- Update their lead activity.
- Manage permitted organization information.
- View their own billing records.

Customers must never access another organization's private information.

Never expose Supabase service-role credentials to the browser.

Use secure server-side operations for administrative actions.

Do not trust client-provided organization IDs without membership verification.

---

# 9. Interface and Pages

## Public Website

- Landing page.
- How it works.
- Pricing.
- FAQ.
- Sign in.
- Registration.

## Customer Application

- Dashboard.
- Leads.
- Lead details.
- Reports.
- Report details.
- Company settings.
- Service areas.
- Cleaning specialties.
- Billing.

## Administrator Application

- Admin overview.
- Permit database.
- Permit details.
- Lead research.
- Lead qualification queue.
- Early Watch queue.
- Qualified leads.
- Customer matching.
- Assignment management.
- Report generation.
- Customer management.
- Billing and credits.

---

# 10. MVP Scope

## Included

- Customer registration and authentication.
- Organization setup.
- Service areas and specialties.
- Manual permit entry.
- CSV import.
- Lead research.
- Contact verification.
- Lead qualification.
- Early Watch classification.
- Customer matching.
- Three-company distribution limit.
- Administrator dashboard.
- Customer dashboard.
- Email reports.
- Lead activity tracking.
- Stripe subscriptions.
- Monthly lead guarantee.
- Billing credits.

## Explicitly Excluded

- Automated permit scraping. (Collection from the county's public map service, 4.2, is not scraping.)
- Automated cold calling.
- Automated sales emails.
- AI-generated unverified leads.
- CRM integrations.
- Mobile applications.
- Exclusive lead pricing.
- Advanced analytics.
- Referral programs.
- Automatic geographic expansion.

---

# 11. Success Metrics

## Initial Validation

- Research two historical full-month Loudoun permit reports.
- Achieve at least six qualified leads per month.
- Approach 20 cleaning companies.
- Obtain three paying customers at $99 introductory pricing.

## Business Metrics

- Monthly recurring revenue.
- Paying customers.
- Customer retention.
- Customer acquisition cost.
- Monthly subscription cancellations.
- Average revenue per customer.

## Lead Quality Metrics

- Qualified leads delivered.
- Contact verification rate.
- Business identification rate.
- Lead relevance.
- Duplicate rate.
- Guarantee credit frequency.

## Customer Outcome Metrics

- Leads contacted.
- Responses.
- Interested businesses.
- Quotes requested.
- Contracts won.
- Time to contract.

---

# 12. Product Principles

1. Quality beats quantity.
2. Never fabricate information.
3. Never distribute incomplete leads as qualified.
4. Never promise that a business needs cleaning.
5. Never distribute one lead to more than three companies.
6. Never distribute outside a customer's service area.
7. Human approval is mandatory.
8. Never pad reports to meet the lead guarantee.
9. Never automatically expand geographic coverage.
10. Build only what supports research, qualification, delivery, and retention.

**The initial product is a focused lead intelligence service, not a general-purpose CRM or sales automation platform.**

### Automation and readiness (M31)

Research may fill empty fields of the lead form, including a drafted cleaning reason; it confirms nothing and verifies no contact. Occupancy is reported separately from identity and is advisory. A proposed automatic-approval rule is displayed and is not in force: only an admin qualifies a lead. Business websites may be read only when `RESEARCH_WEBSITES=1`. Do-not-contact entries are permanent. The public pages are off until `PUBLIC_SITE=1`. No qualification, matching, guarantee, pricing, refund or billing rule changed. See `docs/m31-launch-readiness.md`.

### County business accounts (M30)

Automated research also reads Loudoun County's published Active and New Business Accounts lists. An account is evidence of who occupies an address, never verification, contact information or a lead. Accounts are stored only for permit buildings and are visible to admins only. The nine requirements, the guarantee, pricing and billing are unchanged. No other county is collected: Fairfax's terms do not permit this use. Commercial use of the Loudoun lists is unconfirmed. See `docs/m30-supply-expansion-results.md`.
