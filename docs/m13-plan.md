# M13 plan: outreach status, notes and disputes

Status: **approved on December 28, 2026 with all three recommendations, and built.** Closed with the owner's approval the same day.
Details: "Outreach status, notes and disputes" in `handoff.md`.

## Goal

A company records what happened with each lead it received, and can dispute a lead that is wrong. An admin decides.

## Scope

In: the tracking panel on lead details (status with Undo, notes), the status column and filter on Leads, the dispute
form, an admin review queue.

Out: Overview numbers (M16), reports and email (M14, M15), refunds (M18).

## Database

One new migration. Existing ones unchanged. Everything hangs off the company's own sent assignment.

| Change | Purpose |
|---|---|
| Current status on each sent lead, plus an append-only history | Eight statuses; starts at Not contacted |
| `lead_notes` | Text and time. Added only, as in the design |
| `lead_disputes` | One per company and lead: reason, then the admin's decision, who and when |
| `set_lead_status`, `add_lead_note`, `open_dispute`, `decide_dispute` | The only ways to write. The company comes from the session |

- A status save says which status it replaces, so a slow or stale save can't overwrite a newer one.
- A dispute is accepted through day 14 after delivery (New York), refused on day 15, as `src/lib/billing` already
  computes. It needs a delivered lead that isn't already marked incorrect.
- A confirmed dispute stops the lead counting for that company only. Marking it incorrect for everyone stays a
  separate admin action.
- Blocked companies can do all of this, as approved.

## Screens

- **Lead details** (design: customer PDF, page 3): status list, Undo, notes. Below them, "Report a problem with this
  lead" while the window is open, then the dispute's state.
- **Leads** (page 2): status column and filter.
- **Admin Disputes:** open ones first, with the lead as sent, the reason, Confirm and Reject. No design exists; it
  follows the other admin lists.

## Security

Customers can write only through the four functions, only for leads sent to their company. Companies sharing a lead
never see each other's status, notes or disputes. The server key can't write history or decisions.

## Tests

Isolation between two companies sharing a lead; Undo; out-of-order saves; day 14 and day 15; blocked company; forged
calls; a confirmed dispute affecting one company; keyboard and three widths.

## Decisions needing approval

1. **Lapsed subscriptions.** Should a company that cancelled, or stopped paying, still see and update leads already
   sent to it? M12 as built lets it. Your earlier cancellation rule says access continues to the end of the paid
   period, which can be read as ending then. Recommended: keep access, the same as for blocked companies.
2. **What you can see.** Should admins see a company's statuses and notes? Recommended: statuses yes, to judge lead
   quality; notes no, as they are the company's private sales record.
3. **What the customer is told about a dispute.** Recommended: Confirmed or Not upheld, with a short message the
   admin writes for them. The alternative is the outcome only.
