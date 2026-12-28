# M10 plan: companies, onboarding and settings

Status: **approved with all seven recommendations, and built. Awaiting approval to close.**

## Goal

Real cleaning companies, with service areas and specialties, for M11 to match against.

Done when a new customer signs up, completes onboarding and appears in the admin Customers list; they can change
their company later; and an admin can block and unblock them with a recorded reason.

## Scope

In: onboarding, Company settings, admin Customers, manual block.

Out: matching and assignment (M11), customer lead screens (M12), account settings and the report-email preference
(M16), Stripe and subscription state (M17), any email.

## Dependencies

- Built already: registration and confirmation, `companies`, `company_memberships`, `company_counties`,
  `company_specialties`, `counties` (Loudoun live, Fairfax not), RLS, and the matching rules in
  `src/lib/matching/eligibility.ts`.
- No new packages, services or keys.
- M11 depends on this. M11 will also need subscription state that doesn't exist until M17; the build plan seeds it
  until then, and that is M11's to design.

## Design references

- Company settings: customer PDF, page 6.
- **Not in the PDFs:** onboarding, admin Customers list and company page, waitlist and on-hold notices. These reuse
  the existing components and the settings layout, and will need your review.

## Database changes

One new migration, numbered after `20261229050000`. No reset; existing migrations unchanged.

| Change | Purpose |
|---|---|
| `companies.onboarded_at` | Set once a company has at least one county and specialty |
| `companies.blocked_at` | The manual block. The reason is not stored here, because customers can read their own company row |
| `company_status_events` (new) | Append-only: blocked or unblocked, reason, admin, time. Admins read it; nobody writes it directly |
| `company_waitlist` (new) | Counties a company serves that aren't covered yet (decision 1) |
| Drop `companies.status` | It mixes three different facts (decision 2) |
| `save_company_settings(...)` | One function, one transaction: profile, counties, specialties |
| `set_company_block(...)` | Admin only; requires a reason; writes the event |
| Remove customers' direct column updates on `companies` | So every change is validated in one place |
| Visible-text and length checks | Company name, website, phone; reason |

Rules the database enforces:
- At least one county and one specialty, always, once onboarded (or a waitlist entry, per decision 1).
- Only live counties can be newly chosen. A county already held is not removed if it later stops being live.
- The company is taken from the signed-in user's membership. No company ID is accepted from the browser.
- A save made from an out-of-date page is refused, as in M9.

`create_my_company` stays as it is, apart from the visible-text check.

## Screens

| Screen | What it does |
|---|---|
| `/onboarding` (new) | After account setup: website, phone, employee count, service areas, specialties |
| Customer gate | A company that isn't onboarded is sent to `/onboarding` from every customer page |
| `/settings` | Design page 6: profile, service areas, specialties, "Everything is saved", unsaved-changes warning |
| `/admin/customers` | Company, contact email, counties, specialties, status. Search and status filter. Paged |
| `/admin/customers/[id]` | Profile (read only), block or unblock with a reason, history |

Every screen gets loading, empty, error, validation and permission-denied states, checked at 1440, 768 and 390.

The "Leads this period" column in the handoff waits for M11, when there is something to count.

## Security

- Tenant isolation: a customer can read and change only their own company. Tested across two companies, anonymous
  visitors, and signed-out but unexpired sessions.
- A customer can't block, unblock, read the block history or reason, or change `stripe_customer_id`.
- Block history can't be written with the server key either. Because M17's webhooks will need that key for Stripe
  columns, its access to `companies` is limited by column, not removed.
- A website typed by a customer is shown to admins as a link only if it is `http` or `https`.
- Each admin page and action checks the admin role itself, and the database checks again.

## Tests

- Unit: the form rules, including invisible text, website forms and empty selections.
- Database and API: each rule above; cross-company attempts; a non-live county; the last county or specialty;
  stale and simultaneous saves; block and unblock history; forging attempts by customer and server key.
- Browser: register, confirm, set up, onboard, appear in Customers; change settings; block and unblock; reach
  each new screen by URL in the wrong role; keyboard and focus; the three widths.
- Existing tests that expect a new customer to land on the dashboard will pass through onboarding instead.
- The full run is `pnpm test:isolated`.

## Order of work

1. Migration and its database tests.
2. Onboarding and the customer gate.
3. Company settings.
4. Admin Customers and blocking.
5. Full verification, screenshots, report. Then stop.

## Decisions needing approval

1. **Companies outside covered counties.** The handoff has a waitlist, but the design only lets customers choose
   Loudoun. Recommended: onboarding also offers "We serve Fairfax County, which you don't cover yet". It is kept as
   waitlist interest, not as a service area, so it can never receive a lead. A company with only that is
   "Waitlist"; when Fairfax opens, it chooses it in settings.
2. **Company status.** Today one column holds `active`, `paused` or `waitlist`. Recommended: drop it and work the
   status out from the facts, in this order: Blocked, Setup incomplete, Waitlist, No subscription. M17 adds the
   subscription states. A block can then never switch service on.
3. **What admins can change.** Recommended: block and unblock only. Customers own their profile, areas and
   specialties.
4. **What a blocked customer sees.** Recommended: they can sign in and use settings, and see "Your account is on
   hold. Contact us." without the internal reason.
5. **Required onboarding fields.** Recommended: at least one county (or waitlist) and one specialty; website, phone
   and employee count optional. Employee ranges: 1–5, 6–15, 16–30, 31 or more (the design shows only "6 – 15").
   Size never blocks anyone.
6. **Accounts that already exist.** Recommended: those without areas are sent to onboarding at their next visit.
7. **Account settings** (name, report emails) stays in M16 as planned.

## Not needed for M10, but coming

- Can a customer narrow their areas or specialties in the middle of a period and still get the guarantee refund?
  (Before M18.)
- Does a period in which an admin blocked a paying customer qualify for a refund? (Before M18.)
- May a delivered lead be reopened, and what happens when a correction would return one to research? (Before M11.)
