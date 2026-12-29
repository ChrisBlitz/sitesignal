# M11 plan: matching

Status: **approved with the three recommendations below, and built on December 28, 2026. Awaiting approval to close.**

Where the build differs from this plan:

- The assignment rules live only in the database. The screen asks it why each company can't be given a lead, so
  `ineligibility()` in `src/lib/matching` was removed and its cases are now database tests.
- A subscription lapsing does not remove an unsent assignment. It was not one of the approved causes; sending has
  to check it (M15).

## Goal

An admin gives a qualified lead to up to three eligible companies, and can take it back until it has been sent.
Every rule is enforced by the database, including when two admins click at once.

## Scope

In: the Matching screen, assigning and removing, the "spots used out of three" column, the rules that protect a
delivered lead.

Out: reports and sending (M14, M15), customer lead screens (M12), outreach status and disputes (M13), Stripe (M17).

## Dependencies

- Built: qualified leads (M9), companies, areas, specialties and blocking (M10), and the rules in
  `src/lib/matching` and `src/lib/billing` (M5).
- **Subscriptions don't exist until M17**, and a company can't receive a lead without an active one. M11 adds a
  subscription record that only the database owner or server can write, which Stripe will fill later. A local
  script sets it for development. There is no admin button: admins may block service, never grant it. Until M17,
  no real company can be assigned a lead.
- **Nothing is delivered until M15.** M11 builds the delivery date, the copy of the lead as sent, and the rules that
  depend on them. Tests set them directly.
- No new packages, services or keys.

## Database changes

New migrations numbered after `20261229070000`. Existing migrations unchanged.

| Change | Purpose |
|---|---|
| `company_subscriptions` | Status, period anchor, paid-through date |
| `lead_assignments` | Lead, company, who assigned it and when, delivery date. One per lead and company |
| Delivered copy | The lead exactly as sent to that company. Written once, never edited |
| `assignment_events` | Append-only history of assigning and removing |
| `assign_lead`, `remove_assignment` | Admin only, with a row lock on the lead |

Checked inside `assign_lead`: the lead is qualified and not incorrect; its county is live; no duplicate lead
conflicts; fewer than three companies hold it; this company doesn't already; the company is onboarded, not blocked,
serves the county, does the specialty, has an active or grace-period subscription, and has not had both reports this
period. A company still short of six can get more after both, for the top-up report already approved.

Also enforced: an incorrect lead that was delivered can't be restored; a delivered lead can't be deleted or removed
from a company.

## Screens

- **Matching** (design: admin PDF, page 4): qualified leads with spots used, three spot cards, and every company
  with its area, specialty, leads this period, days left, and either Assign, Remove or the reason it can't be done.
- **Qualified leads:** the "spots used out of three" column.

Loading, empty, error and permission states, at 1440, 768 and 390.

## Security

- Customers get no access to assignments until M12, and never to another company's.
- The server key can't write assignments, delivered copies or history.
- Every admin page and action checks the role, and the database checks again.

## Tests

- Unit: the reason shown for each refusal.
- Database and API: each rule; two and four simultaneous assignments for the last spot; assigning while the lead is
  reopened, corrected or marked incorrect, or the company is blocked or changes its areas; forging attempts.
- Browser: assign, remove, every refusal, a stale page, keyboard, three widths.

## Order of work

1. Database and its tests. 2. Matching screen. 3. Qualified leads column and the delivered-lead rules on existing
screens. 4. Full verification, then stop.

## Decisions needing approval

1. **May a delivered lead be reopened for research?** Recommended: yes, to fix it. Companies that received it keep
   their copy as sent, and no new company can get it until it is qualified again. It can't be moved to Early Watch
   or Not relevant; if it was wrong, mark it incorrect.
2. **A permit correction that would return a delivered lead to research.** Recommended: the same. The correction is
   saved, the lead returns to research, and delivered copies are unchanged. It stops counting only if an admin marks
   it incorrect.
3. **An assigned lead that stops being eligible before it is sent** (reopened, incorrect, company blocked, or the
   company drops that county or specialty). Recommended: remove the assignment automatically, free the spot and
   record why. The alternative is to keep it, flagged, and refuse to send it.
