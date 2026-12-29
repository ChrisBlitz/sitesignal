# M28 proposal: automated business research and lead enrichment

December 29, 2026. Approved and built the same day, with DuckDB as the reader. What was measured when built is in
`docs/m28-results.md`. No business is named.

## The short version

- Matching permits to free public business listings is worth building. It would replace most of the searching.
- It cannot produce qualified leads by itself. A lead still needs a working contact that a person's response
  verified, and a person's approval.
- **It does not fix supply.** In the measurement below, the permit and a listing agreed at 36 locations in eleven
  months, and by a quick reading only about four were private medical or office businesses.

## What was measured

The 390 candidate locations from the January to November county reports, matched by street and suite against two
free sources downloaded today. Counts only; the files are kept outside the repository.

- Overture Maps places, a Loudoun area extract: 48,338 places.
- NPPES (the federal health provider registry), organisations in Loudoun ZIP codes: 2,223.

| Result | Locations |
| --- | --- |
| Candidate locations (195 with a suite, 195 without) | 390 |
| Some listing in the same building | 301 |
| Suite locations with a listing at the exact suite | 114 of 195 |
| ...with exactly one name / with several | 67 / 47 |
| **Permit text also names the listed business** (15 with a suite, 21 without) | **36** |
| ...and that listing has a phone | 33 |
| Suite has one listed name the permit does not mention | 61 |

Limits of this measurement:

- The name comparison is a rough word match, and the 36 were read once by the author. No independent check.
- Most of the 36 are schools, government, shops and services that SiteSignal does not serve.
- One name at a suite can be the **previous** tenant. The 61 are prompts, not identifications.
- Matching ignored city and ZIP. The real build must not.
- Of 15 businesses found by hand earlier, 10 locations have some listing. Of 24 not found by hand, 14 do. Whether
  those listings are the right business was not checked.

## What exists and is reused

| Need | Already there |
| --- | --- |
| Which permits to research | County import, `classify.ts`, `researchPriority` |
| Names from permit text and applicant | `namesInDescription`, `applicantHint` |
| Proposed businesses with sources and dates | `businesses`, `business_candidates`, `candidate_evidence` |
| Alternate names and duplicates | `nameKey`, `duplicatePairs`, reversible merge |
| Contacts with sources, erase list | `business_contacts`, `contact_sources`, `removed_contacts` |
| Human results, conflicts | `verification_records`, the lead's contact verification |
| Qualification, matching, reports | Unchanged |

## What is missing

1. Loading a public dataset, with its release, licence and date.
2. Address and suite normalisation that both sides share.
3. A run that researches every eligible permit without a person starting each one.
4. Fixed rules that grade each result and list conflicts.
5. A way for automation to record a *proposal*: today every write requires a signed-in admin.
6. A business type from the listing's category, so unserved businesses drop out before anyone looks.
7. One screen that shows the graded results and what is left to do.

## Workflow

1. **Load** (monthly): download the Overture Loudoun extract and the NPPES organisations. Store only listings in
   covered ZIP codes, under a new snapshot. A failed or partial load leaves the previous snapshot in use.
2. **Select**: every candidate permit that has no confirmed business.
3. **Identify**: names from the permit text and applicant; listings at the same ZIP, street number, street and suite.
4. **Compare**: group alternate names with `nameKey`; detect conflicts.
5. **Grade** (below) and map the listing category to medical, office or not served.
6. **Propose**: for grades A and B of a served type, create a *proposed* candidate with its evidence. Never
   confirmed, never qualified. Listed phone, website and email stay with the finding, because the database only
   takes contacts for a confirmed business.
7. **Re-run**: when a new snapshot arrives, a permit changes, or a finding is older than 90 days. Same snapshot
   and rules writes nothing.
8. **Person's part**: open the ready list, call, record the answer, approve. Matching and reports then work as now.
9. **Admin research report** (screen and CSV): each result with sources, dates, grade, conflicts and unknowns.
   Customer reports do not change.

## Confidence and evidence rules

| Grade | Rule | Effect |
| --- | --- | --- |
| A, corroborated | The permit names the business **and** a listing places that name at the same suite (or building, if the permit has no suite) | Ready to verify |
| B, location only | Exactly one business listed at the exact suite; the permit does not name it | Proposed, marked possibly the previous tenant |
| C, conflicting | Several businesses at the suite, a different suite for the same name, disagreeing phones, or the permit names another business | Exception queue |
| D, unknown | Nothing that meets A to C | No record; retried next snapshot |

- No percentages. The grade and its reasons are shown.
- Every stored value keeps source, record id, release, licence, the listing's own update date and the date read.
- Two records from the same underlying provider count as one source.
- A listing not updated for 12 months is flagged stale.
- A listing is "found in research". Only a person's recorded answer makes anything confirmed or a contact verified.
- A person's record, a rejected candidate and an erased contact are never overwritten or brought back.

## Data model

One new migration, three admin-only tables with row level security:

| Table | Holds |
| --- | --- |
| `source_snapshots` | provider, release, licence, attribution, loaded at, row count, checksum, complete |
| `source_listings` | snapshot, provider record id, name, name key, street key, suite, ZIP, category, phone, website, email, updated on |
| `research_findings` | permit, listing ids, rules version, grade, reasons, conflicts, served type, run at |

Proposals are written through one new database function for the automation, which records "Automated research" as
the actor and can only create *proposed* candidates and their evidence.

## Sources, terms and cost

Read December 29, 2026. Not legal advice; re-read before building.

| Source | Use | Terms found | Cost |
| --- | --- | --- | --- |
| [Overture places](https://docs.overturemaps.org/guides/places) | Yes | CDLA Permissive 2.0 or Apache 2.0 by record; [attribution](https://docs.overturemaps.org/attribution/) required; monthly. Overture itself warns of duplicates, junk and missing fields | $0 |
| [NPPES](https://npiregistry.cms.hhs.gov/) | Yes, medical | Public federal registry. The API's documentation page would not load, so limits and terms are unconfirmed; a monthly bulk file is the alternative | $0 |
| The business's own website | Later, if approved | Per site; honour robots.txt; one slow request per page. This is new automated collection | $0 |
| [Brave Search API](https://api-dashboard.search.brave.com/documentation/resources/terms-of-service) | No | Forbids storing results beyond transient use | [$5 per 1,000](https://api-dashboard.search.brave.com/documentation/pricing) |
| Google Places, Google Custom Search, Yelp | No | Storage forbidden, closed to new customers, restricted | – |

**Operating cost of the first version: no data fees.** It runs as a script you start monthly, using the existing
database. Hosting it as a scheduled job is a later step.

## AI

Not in this version. The one place it might earn its cost is pulling a business name out of free-text permit
descriptions that the fixed patterns miss. First measure the patterns on 100 labelled permits. If they miss more
than one name in five, add a model step whose answer is accepted only when it is an exact piece of the permit's own
text, and which never supplies an address, contact or verification. Its cost would be quoted then.

## Failures and human review

| Case | Handling |
| --- | --- |
| Download fails or is short of the last one by over 20% | Keep the previous snapshot; show the error |
| Format or category names change | The load stops; nothing is half written |
| One permit errors | Recorded; the run continues |
| Run interrupted | Safe to start again |

A person is needed to: verify a contact, approve a lead, settle grade C, confirm an occupant, and merge duplicates.
A person is not needed to search, copy sources or check for staleness.

## Tests

- Unit: address and suite normalisation; each grade and conflict; category mapping; same-provider sources.
- Integration: row level security; the automation function cannot confirm, qualify or verify; re-runs write
  nothing; erased contacts and rejected candidates stay gone; a partial load changes nothing.
- Browser: the results screen and report, by keyboard and at every width.
- Fixtures are made up. No real listing enters the repository.

## Acceptance criteria

1. One command researches all candidate permits from the eleven real files with no per-permit input.
2. Every stored value shows its source, release, licence and date.
3. A second run on the same data writes nothing.
4. No confirmed business, verified contact or qualified lead is created.
5. You check 30 grade A results (or all, if fewer): at least 9 in 10 are the right business at that address.
6. Unserved business types do not appear in the ready list.
7. The nine qualification requirements, matching, billing and customer pages are unchanged, and all suites pass.
8. The run reports counts by grade and served type, so supply can be judged.

## Dependencies and risks

- One development dependency to read Overture's files (DuckDB, or Overture's own command line tool).
- New businesses are often missing from listings until months after opening.
- Listings lag moves, so grade B can name the old tenant.
- NPPES addresses are self-reported and can be years old.
- Attribution lines must appear wherever Overture data is shown, including any future customer report.
- The guarantee risk in `docs/m26-lead-supply-analysis.md` is unchanged.

## Decisions for the owner

1. **Build it, knowing it saves research time and does not fix supply?**
2. **Verification stays as it is** (a person calls)? Delivering unverified research to customers instead would be a
   different product and would change the qualification rules, the guarantee and what customers are told.
3. **The guarantee and which businesses are served**: six a period is not supported by this data.
4. Later only: may the app read businesses' own websites automatically?
