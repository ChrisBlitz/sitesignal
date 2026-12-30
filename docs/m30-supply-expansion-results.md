# M30: lead supply expansion and business model check

Measured December 29, 2026. "Measured" means counted from a real public source that day. "Estimate" and "assumption" are labelled.

## Answer first

**SiteSignal cannot deliver its current promise today.** It has 0 qualified leads. Over about six months of county permits, 7 locations are worth a call (about 1.2 a month) and 12 more have conflicting sources a person might resolve. Six guaranteed leads a month is not supported for even one customer.

M30 improved the evidence about **who is at an address**. It did not increase the number of leads worth calling (8 before, 7 after).

## 1. What was investigated

- The M19–M29 pipeline and its losses.
- Permit data for Fairfax, Prince William and Arlington.
- Official business lists and registries for Loudoun and neighbouring jurisdictions.
- Why so few locations get a business name.

## 2. Baseline (measured, Loudoun, permits issued in the last 180 days)

The county service returned 920 rows: 259 permits imported, 637 left out (homes and unrelated work), 24 repeats. That is about 43 imported permits a month on average. They cover 213 locations (address and suite). The "before" column is the M29 pipeline run again on the same day's data, and it matches M29's figures.

| Stage (locations) | Before | After | After, % of 213 |
|---|---|---|---|
| Not rejected | 117 | 115 | 54% |
| Business named | 25 | 29 | 14% |
| Identity supported (two sources, or the county's account) | 3 | 13 | 6% |
| Current occupancy supported | 1 | 11 | 5% |
| Published contact, not verified | 24 | 20 | 9% |
| Worth a call | 8 | 7 | 3% |
| Conflicting sources (a person must decide) | 14 | 12 | 6% |
| Contact human-verified | 0 | 0 | 0% |
| Fully qualified | 0 | 0 | 0% |

Contacts went **down** because at some suites the county holds an account for a different business from the one directories still list. The directory's phone number then most likely belongs to a previous tenant. Fewer contacts is the more accurate result.

### Where locations are lost (after)

| Locations | Reason |
|---|---|
| 92 | No source settles which business is there |
| 65 | A kind of business SiteSignal does not serve |
| 15 | Residential, temporary or data center |
| 12 | Sources disagree, or several businesses fit |
| 11 | No tenant space involved |
| 7 | No tenant yet |
| 4 | A business, but no published contact or no stated type |

## 3. Geographic coverage and available sources

Only Loudoun is collected. No service area changed.

| Jurisdiction | Permit data | Business fields | Use for a paid product | Decision |
|---|---|---|---|---|
| Loudoun | Public map service (M29) | Address, suite, description; no applicant or structure type; 83% of the spreadsheet in the October–November comparison | No restriction found; no written permission either | Collected |
| Fairfax | [Official feature service](https://services1.arcgis.com/ioennV6PpG5Xodq0/arcgis/rest/services/Building_Records_PLUS/FeatureServer/0), updated nightly | Address, unit and project name; no description | [County terms](https://www.fairfaxcounty.gov/maps/disclaimer) reserve all rights and authorize reproduction for "internal or personal use" | **Not integrated** |
| Prince William | No building permit layer found on the county's open data server; the permit portal has no public export | None | Terms could not be read | **No source** |
| Arlington | [Open data permit API](https://datahub-v2.arlingtonva.us/api/RealEstate/Permit): valuation fields only | No address or business name | Terms not retrieved | **No usable source** |

Fairfax is the one worth pursuing. A one-off count for November 2026 showed 173 certificates of occupancy and 176 commercial alterations. These are permit rows, not leads or distinct locations. **Ask the county for written permission for commercial use.** With it, this is the largest supply step available. At Loudoun's observed rates it would still not by itself show that six a month is reachable, and Fairfax's rates are unmeasured.

Alexandria and the other independent cities were not investigated for permits.

## 4. Sources considered

| Source | Reveals | Updates | Location | New or existing | Use | Limits and cost | Result |
|---|---|---|---|---|---|---|---|
| [Loudoun Active Business Accounts](https://www.loudoun.gov/DocumentCenter/View/169594/) | Every business with a county account: legal name, trade name, address | Dated October 2, 2026; schedule not stated | Yes, often with suite | Existing | Public file, robots.txt allows it; commercial use not addressed | No phone or type. Includes home businesses. Free | **Integrated** |
| [Loudoun New Business Accounts](https://www.loudoun.gov/DocumentCenter/View/169595/) | Accounts opened in the quarter | Quarterly | Yes | New account (not always a new business) | Same | 416 in Loudoun ZIP codes for July–September. Free | **Integrated** |
| NPPES new organisations | New health care provider records, with phone | Continuous | Yes | New record, not always a new practice | Already used | About 16 a month in Loudoun ZIP codes in 2026 | Used for matching only |
| Arlington business licences | Active licences | Not confirmed | Not confirmed | Existing | Terms not retrieved | API address not found; outside the served county | Rejected for now |
| Fairfax, Prince William, Alexandria new-business lists | — | — | — | — | — | None found published | Rejected |
| Virginia tax/licence records | Licence detail | — | — | — | Confidential under Va. Code 58.1-3 | — | Rejected |
| Fairfax, Prince William permits | See above | | | | | | Rejected |

**Sources without a permit cannot produce a lead.** Two of the nine requirements are a permit number and issue date. A new-business list is supporting evidence, or a separate product that would need your approval. Of the 416 new Loudoun accounts, 53 show a suite or unit, and only 5 of those are recognisably medical or office by name (13 medical and 4 office across all 416, mostly home addresses). At permit buildings, 11 accounts are new and none is medical or office by name. It is not a large hidden supply.

## 5. Monthly opportunity counts (Loudoun, after)

| Month issued | Locations | Not rejected | Business named | Identity | Occupancy | Contact | Worth a call | Qualified |
|---|---|---|---|---|---|---|---|---|
| 2026-07 | 31 | 12 | 7 | 5 | 4 | 4 | 0 | 0 |
| 2026-08 | 27 | 15 | 4 | 1 | 1 | 2 | 0 | 0 |
| 2026-09 | 31 | 23 | 7 | 3 | 1 | 7 | 4 | 0 |
| 2026-10 | 34 | 12 | 1 | 0 | 0 | 1 | 0 | 0 |
| 2026-11 | 48 | 22 | 3 | 1 | 1 | 2 | 1 | 0 |
| 2026-12 (part) | 42 | 31 | 7 | 3 | 4 | 4 | 2 | 0 |

An address with several permits counts once, in the month of its best-evidenced permit.

Fairfax, Prince William and Arlington: not collected.

## 6–8. Identification, contacts, qualified leads

- Business named: 29 of 213 locations (14%).
- Published contact: 20 of 213 (9%). None human-verified.
- Qualified leads: **0**.

Why identification stays low: many permits are for suites with no current listing, the permit seldom names the tenant, and businesses that are still being fitted out have not registered anywhere yet.

Not built, with the measurement behind it:

- **Contact recovery from other addresses:** of 5 county-named businesses without a phone, 0 had a same-name listing with a phone elsewhere.
- **Website research:** most named businesses already have a published phone, so it would add little.
- **Geographic source configuration:** there is one approved county. A configuration layer now would have nothing to configure.

## 9. Automation and remaining manual work

Automated: permit collection, filtering, downloading the four sources, address and suite matching, duplicate grouping across sources, grading, the status table. Nothing is scheduled; `pnpm pipeline:run` is run by hand.

Manual: deciding the conflicts, calling or emailing every contact, recording the reply, writing the rationale, approving each lead, and every report. Nothing here qualifies a lead by itself.

## 10. Capacity needed (arithmetic, not a forecast)

Assumes every customer shares one county and specialty (the best case), each lead goes to at most 3 companies, and no company gets a lead twice. Distinct qualified leads needed a month is the larger of the per-customer number and customers × number ÷ 3.

| Customers | 2 each | 3 each | 4 each | 5 each | 6 each |
|---|---|---|---|---|---|
| 1 | 2 | 3 | 4 | 5 | 6 |
| 5 | 4 | 5 | 7 | 9 | 10 |
| 10 | 7 | 10 | 14 | 17 | 20 |
| 20 | 14 | 20 | 27 | 34 | 40 |

Sharing a lead among three companies means it is not exclusive: three competitors may call the same business. Customers in different specialties cannot share, which raises these numbers.

Measured supply: 0 qualified. Ceiling if every call and every conflict qualified, which is very unlikely: 19 locations in about six months, about **3 a month**. That ceiling would cover 1 customer at 3, never 6.

## 11. Pricing and guarantee recommendations (for your approval; nothing changed)

Gross monthly subscription revenue at $150: 1 customer $150, 5 $750, 10 $1,500, 20 $3,000 (first month $99).

Revenue per distinct qualified lead you must research: $50 with 1 customer at 3 leads, $25 at 6; $150 with 5 or more customers at 3, and $75 at 6. Sharing is what makes the research pay, and it needs supply for several customers in the same area.

1. **Do not sell the six-lead guarantee yet.** Every month would be credited in full.
2. **First measure conversion.** Call the 7 locations and resolve the 12 conflicts. This costs a few hours and turns the biggest unknown into a number.
3. If you want paying customers before supply is proven, consider a small pilot of 1–2 companies with no guarantee and a price you choose. That changes customer terms, so it needs your decision and the code would have to change.
4. At 2–3 leads a month, $150 could be workable with 5 or more sharing customers. It is unproven whether customers will pay $150 for that.

## 12. Infrastructure and operating costs

M30 adds no paid service. It adds one free development dependency (`pdfjs-dist`) and a weekly download of the county's two files (about 6 MB).

Estimates, not checked today: hosting about $20 (Vercel Pro) and database about $25 (Supabase Pro) a month, email free at this volume, card fees about 3% plus 30 cents. Research time is the real cost and has not been measured.

## 13. Legal and data-use uncertainties

- **Loudoun business lists:** published for the public, with no stated restriction and no permission for commercial use. The county also says most business tax information is protected and that a list of businesses that opted in to release is available on request. **Ask the Commissioner of the Revenue (Business Tax, 703-777-0260) in writing before relying on it commercially.** To stop using it, remove the `loudoun` entry in `scripts/research-run.mjs`.
- The lists include home-based individuals. Only accounts in a permit's building are stored. Names are admin-only and are not in the repository.
- The list links are stable today and the run fails loudly if the document changes form.
- Fairfax terms forbid what SiteSignal would need. Arlington and Prince William terms are unconfirmed.

## 14. Remaining blockers

1. No lead has been verified by contact, so the conversion rate is unknown.
2. Too little supply in one county.
3. No second county with usable and permitted data.
4. Written permission for Loudoun and Fairfax data.
5. From before M30: production hosting, scheduling, live billing and email are not set up.

## 15. Is the business model viable?

**Not as currently defined** (Loudoun, medical and office cleaning, six guaranteed, $150). It is **unproven** at 2–3 leads a month. It could change with permission to use Fairfax data and a measured conversion rate that is high. Without both, the better use of effort is a different lead source or a different promise, decided with real calls behind it.

## What changed in the product

- Loudoun's two business lists are a third research source (rules `m30.1`).
- When several businesses are listed at a suite and only one has a county account, that one is named, as grade B (may be a previous tenant), never as confirmed.
- Admin → Operations shows supply by month, keeping business named, identity, occupancy, contact and qualified apart.
- Migration `20261229290000_county_business_accounts.sql` allows the new provider.

Limits: a directory that uses a business's legal name while the list shows its trade name is treated as two businesses. The county list was checked against the real files, but no identification was checked by a person, so accuracy is not measured.

## Testing

- Typecheck, lint, production build and 507 unit tests pass on the final code.
- Database tests and 1,208 integration tests pass. All 152 browser tests passed with two workers.
- After that full run, one change to how the monthly table orders permits was checked with the unit tests and the pipeline browser test.
- With the default number of workers, two full runs failed: sign-in and screen waits over 5 seconds, on different screens each time, with the Mac at a load of 10 to 15 from system services. Load is the likely cause, not proven.
- The accessibility sweep was not run. The one new screen element is a table on Admin → Operations.
