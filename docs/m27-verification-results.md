# M27: business verification and demand validation

Recorded December 29, 2026. **M27 is not complete: nobody has verified any candidate yet.** The workflow and the
sample are ready. The verification itself needs a person to speak with each business.

**Verdict: promising, but more verification required.** This is about whether to keep testing, not about demand.
There is no evidence yet that a cleaning company would buy these leads, and permit supply still does not support
the current guarantee.

## Sample

20 permits chosen by `scripts/verification-sample.mjs` from the M26 research files. The same files give the same
sample. The names, sources and published contacts are in a private worksheet outside the repository.

Selection: researched permits with a relevant use, ordered by how clear the business was, then whether a published
contact was found, medical before office, newest issue month, permit number. Verification results play no part.

| | Count |
| --- | --- |
| Selected | 20 |
| Research pointed to one business | 11 |
| Research left it uncertain | 4 |
| No business found | 5 |
| Medical or dental use | 15 |
| Office use | 5 |
| Published contact recorded in research | 6 |
| Address names a suite or unit | 15 |

It is not a random sample. It leans towards candidates most likely to check out, so its rates will overstate what
permits in general would give. Of all M26 research (45 permits), 15 were identified, 6 ambiguous and 24 not found.
Of those, the relevant-use ones give 11 and 4, so there were not 20 identified candidates to choose from.

## Online research on five candidates (December 29, 2026)

Entered by Claude at the owner's request, from public web pages. **This is research, not verification.** Nobody has
contacted these businesses, and no item is confirmed.

| Permit | Listed online at the street address | Suite or unit | Published phone found | Judgement |
| --- | --- | --- | --- | --- |
| BLDC-2026-024667 | Yes (press release) | Matches | Yes | Best of the five |
| BLDC-2026-043366 | Yes (company site) | Conflicts | Yes | Possible, uncertain |
| BLDC-2026-050163 | Yes (booking page) | Conflicts | Yes | Possible, uncertain |
| BLDC-2026-041677 | Yes (company site) | Matches | Yes | Weak |
| BLDC-2026-032365 | Yes (company site) | Matches | Yes | Weak |

The phone numbers are not stored in the application. The results below count human verification only.

## Results

| Measure | Result |
| --- | --- |
| Candidates selected | 20 |
| Candidates examined by a person | 0 |
| Businesses confirmed | Not yet verified |
| Locations confirmed | Not yet verified |
| Suites or units confirmed | Not yet verified |
| Contacts confirmed | Not yet verified |
| Conflicting information | Not yet verified |
| Unable to verify | Not yet verified |
| Commercially relevant | Not yet verified |
| Fully qualified leads | 0 |
| Assignable leads | 0 |

**Observed verification rate: none.** A rate uses only candidates actually examined, and there are none. Nothing
waiting to be done is counted as a failure or a success.

## Method

A check counts as confirmation only when a real person answered: a phone conversation, a genuine email reply, a
visit, or another described human check. The database refuses "confirmed" from a website or listing, and refuses it
without the role of the person who answered. No call, email or visit was made, and no new web research was done.

Evidence so far is the county permit files and the M25 and M26 research (both dated December 29, 2026). The M26
published contacts came from search-result summaries; the pages themselves were not opened. So they are leads to a
source, not a source.

## What research suggests, unverified

These are the problems to resolve on the calls. None is a finding about contact or address accuracy.

- One candidate's website gives suite 145 where the permit says 140.
- One gives Suite 101 on one page and "Unit 1" in another notice.
- One published number belongs to the same company's other location.
- One business's numbers all tie to other addresses.
- One company has two permits in different towns, with no number found for one of them.
- Two addresses in the sample each have two permits. These are different suites until shown otherwise.

## Commercial model

Nothing about price, Stripe, billing periods, the guarantee calculation or past records was changed.

| Question | Answer now |
| --- | --- |
| Is the six-lead guarantee sustainable? | No. Named-use new locations average 4.7 a month (1 to 8), before any are lost at verification. 7 of 11 months had fewer than 6. |
| A smaller number? | Not enough evidence for any number. One cannot be chosen until a verification rate is measured. |
| Pay per qualified lead? | A better fit for uneven supply, because it promises nothing that supply cannot deliver. Whether anyone would pay, and how much, is unknown. |
| A research-first trial before subscriptions? | Recommended. Give a few cleaning companies verified leads free or one at a time, and record what they say. |
| Enough supply in Loudoun for the current customer? | Not shown, and unlikely at six leads a month for each company. |
| Reconsider the specialty? | Medical and office are the named uses found. Widening needs customer feedback first, not a guess. |
| Research another county? | Worth a later milestone to measure supply only. Fairfax is not enabled. |

**Recommendation:** keep the guarantee away from new customers and charge nobody. Verify these 20, then show the
results to real cleaning companies using [the feedback sheet](pilot/customer-feedback.md). Decide pricing after
that. Any pricing change needs your approval.

The step-by-step checklist is [m27-verification-execution.md](m27-verification-execution.md).

## To finish M27 (manual)

For an adult you authorise to speak for the business:

1. Import the county reports into your own app, then use Verification > Add permits with the numbers in the
   worksheet.
2. For each candidate, find the business's published contact and record it in lead research.
3. Call or write yourself. Say who you are and why. Take "no" as final.
4. Record each answer in Verification, including failures.
5. Add a value assessment, and qualify only where all nine requirements are met.

M27 is complete when the sample has been meaningfully examined. A negative result counts as examined.

## Limits

- The workflow has not been used by a real researcher.
- The role of whoever answered is chosen by the admin and cannot be checked.
- Notes are refused if they hold a phone number, email address or titled name. Other names cannot be detected, and
  records cannot be erased, so names must be left out by hand.
- A record is tied to the permit, not to one business. If a permit has two candidates, record the one confirmed.
