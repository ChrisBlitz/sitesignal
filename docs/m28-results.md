# M28 results: automated business research

December 29, 2026. No business is named. Measured with the January to November 2026 county reports and both sources
downloaded that day, in a database built for the test and removed afterwards.

## Short version

- One command researches every candidate permit with no per-permit input. It took 38 seconds.
- It proposed 20 businesses. It confirmed none, verified no contact and qualified no lead.
- **19 locations are worth a person's time** (served type, one business at the address). Only 4 of them have the
  permit itself naming the business. Zero can be qualified until a person verifies a contact.
- Supply is still far below six a month: 19 over eleven months is under two, before any call is made.

## Results by location

| Measure | Count |
| --- | --- |
| Candidate permits researched / locations | 435 / 390 |
| Locations with a listing in the same building | 300 |
| Locations where one business was matched | 91 |
| ...at the exact suite | 67 |
| Locations with listings but none at the exact suite (address only) | 188 |
| Matched businesses with a published phone / email (not verified) | 78 / 22 |
| Grade A corroborated / B location only / C conflicting / D unknown | 17 / 62 / 48 / 263 |
| Ready to verify | 2 |
| Check the tenant | 17 |
| Conflicts for a person | 40 |
| Unknown | 263 |
| Found, but a type not served | 68 |
| Served and worth checking (ready plus check), with a phone / email | 19 (16 / 6) |
| Failed in the final run | 0 |
| Qualified, or able to qualify without a person | 0 |

Conflicts: 37 suites list several businesses, 2 permits appear to name a different business, 1 business is listed at
another suite.

**Duplicates.** 2,573 source records at permit addresses were grouped into 2,238 entries (counted per permit). A
second run with a fresh download of both sources wrote no finding and proposed nothing.

**Failures.** The first real attempt failed to download Overture: the command line tool's version was withdrawn for
a security flaw and could not list releases. The run recorded the error, used the other source and carried on. The
tool was replaced with DuckDB, which also removed the need for Python.

## Compared with the proposal's estimate

| | Proposal (rough) | Built |
| --- | --- | --- |
| Candidate locations | 390 | 390 |
| Listing in the building | 301 | 300 |
| Permit and listing agree | 36, loose word match | 17 grade A, strict rules |
| Served prospects the permit names | about 4, by reading | 4 (2 ready, 2 listed without a suite) |

Grade A fell because the rules are stricter and because 16 of the 17 are types not served or not offered as
prospects (schools, government, shops, restaurants). Two are medical.

## How much to trust it

- No person has checked any match. The acceptance check (you review grade A results) is **not done**; there are only
  17, of which 2 are served types.
- Two faults were found by reading the first output and fixed: a permit naming another company with a lower-case
  "llc" still suggested the listed business, and a county department was offered as an office prospect.
- Most "check the tenant" results are location only. Several permits read like a new or changed tenant, so the listed
  business may be the one leaving.
- Source categories are imperfect (for example a waxing studio listed as an office service).
- At least one of the 4 named prospects is a national chain, where cleaning is probably bought centrally.

## Sources, licences and cost

| Source | Read | Licence | Cost |
| --- | --- | --- | --- |
| [Overture Maps places](https://docs.overturemaps.org/guides/places), release 2026-12-16.0 | 48,333 records, 4,547 kept | CDLA Permissive 2.0, Apache 2.0 or CC0 1.0, by record; [attribution](https://docs.overturemaps.org/attribution/) shown on screen | $0 |
| [NPPES registry](https://npiregistry.cms.hhs.gov/) API | 2,223 organisations, 555 kept | US federal public data. **The API's terms and limits page would not load, so they are unconfirmed**; one request a second | $0 |

Only listings in a permit's building are stored. People's names from the registry are never kept. A number or address
that was erased or marked do not contact is removed from the listings and results.

Ongoing cost: none. One development dependency, `@duckdb/node-api` (MIT); it fetches its own file-access extension
on first use.

## What a person still does, and why

| Work | Why it isn't automated |
| --- | --- |
| Call to verify a contact | The rules need a real person's answer; a listing proves nothing about who is there today |
| Confirm the business | A listing can be out of date; confirming is a decision |
| Settle conflicts | Several businesses at one suite cannot be told apart from listings |
| Contact role, cleaning rationale, approval | Qualification requirements, unchanged |
| Find the 263 unknown | No free source says who is there. Running again later may find new listings |

## Not built

Reading businesses' own websites (needs your approval), any AI step, a scheduled hosted run, and delivery of
unverified research to customers.
