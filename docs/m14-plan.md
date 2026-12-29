# M14 plan: report drafting and preview

Status: **approved on December 28, 2026, with the address, permit number and contact in the email, and built.**
Closed with the owner's approval the same day. Details: "Report drafting and preview" in `handoff.md`.

## Goal

An admin sees which companies are due a report, and reviews exactly what each one will receive.

## Scope

In: the admin Reports screen (design: admin PDF, page 5), the due list, an optional introduction, the email preview,
the guarantee total for the period.

Out: sending, delivery and the Send button (M15), customer report screens and PDF download (M16), refunds (M18). No
email leaves the app and no Resend key is needed.

## How it works

- **Each company has its own dates.** Reports are due on day 14 of its billing period and two days before the period
  ends (`src/lib/billing`). This replaces the design's single monthly calendar.
- **The due list** shows companies that are receiving service and aren't blocked: report number (1, 2 or top-up), due
  date, overdue or not, leads ready, and progress toward six. It replaces the design's two drop-downs as the way in.
- **A report holds every lead assigned to the company and not yet sent.** To hold one back, remove it in Matching.
- **A lead that no longer fits is shown as held back, with the reason,** and left out of the preview. This covers the
  checks listed under "Required in M14 and M15" in `handoff.md`.
- **Nothing to send, no report.** A report with no leads can't be prepared for sending.
- **A top-up** is offered only while the company is short of six after two reports.
- **The preview** is produced by the same code M15 will send, in HTML and plain text. It states that the businesses
  are potential opportunities and are not confirmed to be seeking cleaning (SPEC 4.7).
- **The guarantee box** counts across both reports. It says "full plan price" without a dollar figure, because which
  price applied isn't known until payment exists (M17).

## Database

One new migration. Existing ones unchanged.

| Change | Purpose |
|---|---|
| `reports` | Company, optional introduction, who last edited it and when. One unsent report per company |
| Admin-only functions | The due list, a report's leads with any reason held back, saving the introduction |

Customers get no access to reports in this milestone.

One move from the original build plan: freezing the report's contents happens in M15, in the same step as sending, so
there is no sent state that nothing can reach.

## Security

Admin only, checked by the page, the action and the database. The preview renders lead text as text, never as markup.
The server key can't write reports.

## Tests

Due dates including short months; which companies appear; each reason a lead is held back; top-up only while short;
count across both reports; preview content and escaping; customers and visitors refused; keyboard and three widths.

No new packages.

## Decision needing approval

**What goes in the report email.** The design's preview shows the business, the reason, the evidence and who to ask
for, then says "Phone numbers, emails and permit details are in the full report". `SPEC.md` 4.7 says each report
includes the address, permit number and working contact.

- **Include them (recommended).** A cleaner can call straight from the email, and it matches the spec. The cost: the
  contacts are easier to forward to someone who isn't paying.
- **Follow the design.** Shorter, and brings customers into the app. They must sign in to get a phone number.
