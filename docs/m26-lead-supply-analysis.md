# M26: lead supply across eleven months

December 29, 2026. Loudoun County, January to November 2026. No real business is named in this repository.

**Verdict: supply is insufficient for the current business model** (six qualified leads a billing period,
guaranteed). No lead has been qualified, and permits that name a served use arrive at 4.7 new locations a month,
below six even if every one of them qualified.

## Data

The county's monthly Excel reports from
[Issued Building Permit Reports](https://www.loudoun.gov/1164/Issued-Building-Permit-Reports), downloaded one at a
time on December 29, 2026, ten seconds apart. The county's `robots.txt` does not disallow them, and no terms
prohibiting download were found on that page or its privacy and copyright page. The app itself still fetches nothing.

| Month | Document (`/DocumentCenter/View/`) | SHA-256 starts |
| --- | --- | --- |
| Jan | 218841 | `eeebe7bc56b5facc` |
| Feb | 219756 | `c3c9418c8f43a87b` |
| Mar | 220476 | `6d79b265276d7596` |
| Apr | 220882 | `d3c3f4b0f0f365cf` |
| May | 221245 | `9105c3fd94ddecb8` |
| Jun | 221616 | `fbbea3b077a8c965` |
| Jul | 221905 | `9c09a96ba1251488` |
| Aug | 222212 | `397aa986453c9de0` |
| Sep | 222574 | `f292fad4560821a7` |
| Oct | 222912 | `183d695c384d969d` |
| Nov | 223212 | `c96654a2e616a448` |

M25 had October and November 1–15, so this adds nine months and the second half of November. The files are kept
outside the repository in `~/sitesignal-pilot/county/2026/`.

Imported through the database's import function into a throwaway database: 7,323 rows, **755 imported**, 6,565 left
out, 3 invalid. Uploading all eleven again imported nothing. Left out, counted by the import rules: 4,430 not a
commercial building permit, 1,539 structure type, 584 work class, 12 permit status.

Reproduce:

```
node scripts/supply-report.mjs <folder of .xlsx> --research <research notes.json>
```

It uses the app's own import and classification code. The research notes are private and are not in the repository.

## Month by month

Permits are counted by issue month. A location (address and unit) counts once, in the month first seen. Every
imported permit has a street address, so every candidate has a usable location.

| Month | Rows | Imported | Relevant | Potential | Insufficient | Excluded | Candidate locations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Jan | 397 | 51 | 6 | 15 | 12 | 18 | 32 |
| Feb | 461 | 59 | 5 | 16 | 18 | 20 | 33 |
| Mar | 533 | 79 | 3 | 23 | 23 | 30 | 44 |
| Apr | 576 | 92 | 2 | 10 | 19 | 61 | 31 |
| May | 1,086 | 146 | 6 | 30 | 35 | 75 | 69 |
| Jun | 885 | 76 | 9 | 25 | 23 | 19 | 48 |
| Jul | 710 | 65 | 7 | 21 | 12 | 25 | 37 |
| Aug | 940 | 51 | 6 | 28 | 7 | 10 | 31 |
| Sep | 602 | 42 | 4 | 15 | 16 | 7 | 31 |
| Oct | 632 | 39 | 1 | 6 | 5 | 27 | 12 |
| Nov | 501 | 55 | 6 | 10 | 11 | 28 | 22 |
| **All** | **7,323** | **755** | **55** | **199** | **181** | **320** | **390** |

Research and qualification. "Not researched" is unknown, not zero.

| Month | Researched | Not researched | Identified | Ambiguous | Not found | Published contact | Verified | Qualified | Assignable |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Jan | 0 | 32 | – | – | – | – | 0 | 0 | 0 |
| Feb | 0 | 33 | – | – | – | – | 0 | 0 | 0 |
| Mar | 1 | 43 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| Apr | 0 | 31 | – | – | – | – | 0 | 0 | 0 |
| May | 3 | 66 | 1 | 0 | 2 | 0 | 0 | 0 | 0 |
| Jun | 5 | 43 | 2 | 0 | 3 | 2 | 0 | 0 | 0 |
| Jul | 4 | 33 | 3 | 1 | 0 | 0 | 0 | 0 | 0 |
| Aug | 7 | 24 | 2 | 0 | 5 | 1 | 0 | 0 | 0 |
| Sep | 3 | 28 | 1 | 1 | 1 | 1 | 0 | 0 | 0 |
| Oct | 12 | 0 | 3 | 0 | 9 | 1 | 0 | 0 | 0 |
| Nov | 10 | 12 | 3 | 4 | 3 | 2 | 0 | 0 | 0 |
| **All** | **45** | **345** | **15** | **6** | **24** | **7** | **0** | **0** | **0** |

## Research method and conversion

Two desk passes, both done by Claude: one web search per address or named business, plus the page it led to. No
paid data, no scraping, no calls or messages. A published number is recorded only when its source ties it to that
address. **Nothing is human verified**, and no record in the app was marked contacted or verified.

| Pass | Candidates | Identified | Published contact | Verified |
| --- | --- | --- | --- | --- |
| M25: October and November 1–15, all candidates | 23 | 5 (22%) | 2 (9%) | not attempted |
| M26: May to November permits naming a medical or office use (best case) | 22 | 10 (45%) | 5 (23%) | not attempted |

(M25 reported 24 candidates; one, a home sales office, is now excluded.)

- Identified is not the same as a prospect. Several are branches of national firms or a hospital system, where
  cleaning is likely bought centrally. That is an inference, not checked.
- In the M25 pass, no served business was identified among candidates whose permit did not name a use.
- More effort would probably identify more occupants. How many is not measured.

## Supply

| Measure | Result |
| --- | --- |
| Qualified leads a month: average, median, best, worst | 0, 0, 0, 0 |
| Months with no qualified lead | 11 of 11 |
| Leads assignable to a customer | 0 |

These zeros mean no contact has been verified, not that no lead could qualify. What can be measured is the ceiling:

| New locations a month | Average | Median | Worst | Best |
| --- | --- | --- | --- | --- |
| Permit names a served use (medical or office) | 4.7 | 5 | 1 | 8 |
| All research candidates | 35.5 | 32 | 12 | 69 |

- Seven of eleven months had fewer than six named-use locations. Supply varies eightfold.
- The named-use count is too high as a market figure: it includes county government offices and office space inside
  data centers, which are unlikely customers.
- Medical or dental alone: 25 locations in eleven months, about 2.3 a month.

**What six a period needs (estimate, not measured).** If 25–50% of named-use locations could be verified (assumed),
they give about 1–2 qualified leads a month. The remaining 4–5 would have to come from about 30 locations a month
whose permit names no use, roughly one in seven. The sample so far found none in about 20. A lead can go to three
companies, so with more than three similar companies the need grows to about two qualified leads per company.

## Matching and market

- **No real customer profile exists**, so no lead can be assigned and there is nothing to match against. Matching
  rules are tested with made-up companies.
- Geography does not restrict anything yet: service areas are counties and all this data is one county.
- Of 390 candidate locations, 25 name a medical use, 33 an office use and 332 name none.
- The larger market in the permits is not served: 136 permits name another kind of business, mostly restaurants,
  shops and warehouses. Serving them, or adding a county, is the owner's decision. Nothing was expanded.

## The six-lead guarantee

Nothing about the guarantee, price, Stripe or billing was changed.

**Recommendation: stop offering the guarantee to new customers until verification has been measured, and do not
charge anyone first.** With no verified lead and a ceiling below six, a guaranteed month would most likely be
credited in full, after research time was spent on it.

To measure: call or email about 20 identified candidates and record who confirms the business and location. Then
choose between keeping the minimum, a lower minimum, or no minimum with a price per qualified lead. None of these is
implemented.

## Classification changes

Three defects in `src/lib/permits/classify.ts`, with regression tests. Classification is worked out when viewed and
never stored, so earlier results are reproducible from commit `4eab926`.

| Change | Permits affected (`BLDC-2026-` unless shown) |
| --- | --- |
| Builders' home garage and model home sales offices are excluded, not relevant | 004084, 013170, 013172, 016809, 018839, 022233, 045464, BLDC-2025-050614, BLDC-2025-050616 |
| Mental health, emergency room and similar count as medical | BLDC-2025-057319, BLDC-2025-020473 |
| "Office renovation", "office tenant", "new office" count as office use | 000480, 000830, 000831, 018451, 022497, 024304, 045598 |
| A tenant's fit-up inside a shell building is kept | 001593, 028524, BLDC-2025-046461 (now candidates); 012790 (now "not served") |
| Data halls are data centers | With the shell change, data hall permits 004249 and 004258 stay excluded |

Net: relevant 54 to 55, potential 212 to 199, insufficient 187 to 181, excluded 302 to 320. One M20 test expected a
home garage sales office to read "potentially relevant"; it now uses a different example for the same behaviour.

Known weaknesses left alone: a seasonal store can read "potentially relevant", county government offices read
"relevant", and a mechanical permit that mentions office space reads "relevant".

## Other defects found and fixed

| Defect | Fix |
| --- | --- |
| A county month over 1,000 rows showed the rows past it as "refused by the database", though they were processed | The import answers with one value |
| Erasing a contact left it on leads not yet sent | Removed there; a qualified lead with no other verified contact returns to research |
| An erased contact could still be sent | A lead holding it can't be assigned or sent, and a written but unsent email is held |
| Erasing a contact also erased its do-not-contact request | A digest of the number or address is kept, and recording it again restores the request |
| The same business under an unrecorded name passed the duplicate check | A shared phone or email at one location is flagged for a person |
| The research queue didn't say what to do next | Named or confirmed businesses come first, each with its next step |

## Limits that remain

- Erasure does not rewrite sent emails, delivered copies, the lead history, the record of a lead already sent, county
  rows, or a name typed into free text such as the evidence.
- The digest of a phone number can be guessed by trying numbers. It is in a schema the API can't reach.
- Do-not-contact still warns and does not block delivery, as decided in M22. A suppression list is still required
  before any outreach.
- Evidence links are not opened: the app fetches nothing, by design.
- A stopped schedule can only be noticed from outside. `HEARTBEAT_URL` is supported; no watching service was set up.
- A shared phone with different names at different addresses is not flagged.
- Eleven months of one year; December and earlier years not read. One reader did the desk research.
- Nothing has run on hosted Supabase, Vercel or real Resend. Safari, Firefox, real phones and screen readers are
  untested.
