# M8 plan: lead research and contact verification

Status: **approved with the three recommendations below, and built** (December 28, 2026).

Built beyond or differently from this plan:
- The database also refuses a second lead with the same business name at the same main-permit address and city
  (the approved one-lead-per-business-and-location rule), not only suggests it.
- After a rename, an optional detail that was Verified is saved as Estimate.
- Unsaved changes warn on links, reload, closing the tab, the phone section menu, log out, and Back and Forward.
  Back and Forward rely on the browser's Navigation API: browsers without it don't ask, and Chrome won't hold back a
  second Back press until the page has been used again.
- Queue rows show the permit number, so grouped permits can be told apart.

## Scope

M8 lets an admin research a permit and save it as a draft lead, with contacts verified and the nine-item checklist live.

Not in M8: qualifying, Early Watch, Not relevant, marking a lead incorrect (all M9); companies (M10); matching (M11); anything customers can see (M12).

## What already exists

- Permits with fixed authorities, recorded history, removal and correction.
- `lib/validation/qualification.ts`: the nine-point checklist, and clearing confirmations when the name, reason or evidence changes.
- `lib/validation/contact.ts`: the four verification states, phone and email checked separately.
- Admin route protection, the live-session rule, status marks, evidence marks, a "Lead research" sidebar link with no page yet.
- The research screen design (Admin PDF, page 3).

No prerequisite is unfinished. The hosted test and email domain are launch requirements and do not block M8.

## Database: one new migration

| Table | Holds |
| --- | --- |
| `leads` | business name and type, address confirmation (who, when), job title to ask for, reason, evidence source and detail, evidence confirmation (who, when), main permit, optional details with their source |
| `lead_permits` | which permits belong to a lead; a permit belongs to one lead at most |
| `lead_contacts` | one phone and one email per lead: value, state, method, date, researcher, where the value was found |

Constraints: evidence source is one of the five decided values; a verified contact must have a date, a researcher and the matching method (call for phone, reply for email); confirmation dates cannot be in the future.

Functions (admin only, each one transaction):
- `save_research`: locks the permit row, creates or updates the draft, moves a New permit to In research. A stale version is refused.
- `attach_permit` and `detach_permit`: group a second permit under a lead, or undo that. The main permit cannot be detached.

Rules enforced in the database, so no client can skip them:
- A new business name clears the address confirmation, contact verifications and evidence confirmation that were carried over. Ones re-confirmed in the same save are kept.
- A new contact value clears that contact's verification. A new reason or evidence clears its confirmation.
- Correcting a researched permit clears what it makes stale (decision 2).
- Two admins saving a permit's first draft at once produce one lead.

## Security

- Row-level security on all three tables: admins read; nobody writes directly, only through the functions.
- Signed-out and ended sessions are refused, as elsewhere.
- Customers and anonymous visitors get nothing. Customer access is designed in M12.
- Verifier and timestamps come from the database, never the browser.
- Inputs validated with Zod on the server; source links limited to http and https.

## Screens

- `/admin/research`: queue of New and In research permits.
- `/admin/research/[permitId]`: queue, original permit and form, live checklist. Columns stack on tablet and phone.
- Form: business, contacts, who to ask for, cleaning opportunity, optional details, **Save draft**.
- "Possibly the same business" suggestions when the name or street address matches another lead. The researcher decides.
- Permit page: link to start or open research.
- **Qualify lead** is shown but stays off until M9. Early Watch and Not relevant are not shown until M9.
- Loading, empty, error, validation and permission-denied states. Unsaved changes warn before leaving.

Two changes from the design:
1. Phone and email each get their own state and confirmation, replacing the single "Confirmed working by" list. (Follows the approved independent verification.)
2. Each optional detail shows its source: Verified, Permit record or Estimate. The opening window is always Estimate. (Needed for the honesty rule.)

## Tests

| Level | Covers |
| --- | --- |
| Unit | input validation, clearing rules, job title only, website listing never verifies |
| Database | row-level security on, no direct write grants, function permissions |
| Integration | anonymous, customer, admin and ended session; direct writes refused; lock on first save; stale save; two simultaneous first saves; grouping limits; correction clears verifications |
| End to end | save and reload a draft, checklist updates, name change clears checks, group two permits, keyboard use, no sideways scrolling at 390, 768 and 1440 |

Every existing test must still pass. Screenshots at 1440, 768 and 390.

## Commits

1. Migration, database and integration tests.
2. Server logic and validation.
3. Research queue and form.
4. Grouping permits under one lead.
5. End-to-end tests, screenshots, notes. Then push and stop.

## Decisions for the owner

1. **Grouped permits:** which permit supplies the lead's number, issue date and project type? Proposed: the one research started on, and the researcher can change it.
2. **Permit corrections after research:** proposed: a changed address clears the address confirmation and both contact verifications; a changed description or project type clears the evidence confirmation, if the evidence source is the permit record.
3. **Design change 2** above.

Defaults unless you say otherwise: a saved draft cannot be discarded (its permit stays locked, and corrections still work); one permit cannot produce two leads.

## Completion after the audit (December 28, 2026)

Migration `20261229030000_lead_locations.sql` adds whole-word address matching, one duplicate rule used by every
write path, conflict reporting, a guard against qualifying a duplicate, and refusal of future-dated confirmations.

Known limits of matching:

- Street words spelled outside the common list, typos, and a different town name for the same building are not
  recognised as the same place.
- Business names that differ by more than punctuation, "&" or a legal ending are treated as different businesses.
- Two leads for one business at one location can't be merged. The older one stays usable.
- An admin can still group a permit at an unrelated address under a lead.

Rolling back: the migration changes no rows. It can be undone by a new migration that drops the new triggers,
functions and index and restores the previous `save_research`, `attach_permit`, `set_main_permit`, `similar_leads`,
`permits_nearby` and `street_key` from `20261229020000_lead_research.sql`. Restoring `street_key` brings its
matching fault back with it.
