# M29 results: the automated pipeline

December 29, 2026. No business is named. Measured by running the real pipeline against the county's live service, in
a database built for the test and removed afterwards.

## Short version

- Permit collection, classification, research and the qualification check now run from one command with nobody
  signed in. A daily GitHub schedule is written but **not switched on**: nothing runs by itself yet.
- On real data, **no permit goes from the county to a customer's report without a person.** Qualification requires a
  human answer and an approval, and this milestone does not change that.
- The larger problem is supply. The pipeline found **8 locations worth a phone call in about six months** of permits.
  The guarantee is six qualified leads a month. Changing the qualification rules would not close that gap.

## What is automated

| Step | Automated | Notes |
| --- | --- | --- |
| Collect permits | Yes | County map service, last 180 days, three attempts |
| Detect duplicates and changes | Yes | A change is flagged for review, never applied |
| Keep original records and history | Yes | Each county row as received, and one import record per run |
| Classify | Yes | Existing rules, each with its reason |
| Identify businesses and published contacts | Partly | Only where Overture or NPPES list the address |
| Qualification check | Yes | Explains all nine requirements; qualifies nothing |
| Reject clear failures | Yes | By classification or business type |
| Qualify | **No** | A call or reply, then your approval |
| Match customers | Yes, **off by default** | Asks you when more companies are eligible than spots |
| Reports | Yes, **off by default** | M24, unchanged |
| Retry, locking, health, failed-run notice | Yes | GitHub emails on failure; optional heartbeat |

## The permit source

The county's website lists its monthly spreadsheets through `/Admin/…`, which its `robots.txt` closes to automated
clients, so that is not used. The county's public map server has a
[LandMARC permits layer](https://logis.loudoun.gov/gis/rest/services/LMARC/LandMARC_Permits/MapServer/1) that
answers queries without a login.

| | Map service (automatic) | Monthly spreadsheet (your upload) |
| --- | --- | --- |
| Freshness | Daily snapshot | Monthly |
| Permits | Only those still "Issued" | All |
| Structure type | No | Yes |
| Applicant | No | Yes |

- **Coverage:** 78 of the 94 permits imported from the October and November spreadsheets (83%) were in the service.
  The rest were absent, probably because they had already left "Issued". Daily collection should catch more; that is
  not yet measured.
- **Apartments:** without structure type, rules on the description leave them out. On 2026 data they drop 1,407 of
  1,522 apartment and data-centre rows and 2 of 444 real imports.
- **Applicant:** without it, fewer businesses can be corroborated. Uploading the spreadsheet adds it to the record.
- **Terms:** the county's [GIS disclaimer](https://logis.loudoun.gov/loudoun/disclaimer.html) disclaims accuracy and
  liability. I found no restriction on use, and also no written permission for commercial use. Before charging
  customers, ask the county's mapping office (703-771-5778). The service could change without notice.

## Measured on real data

939 rows received; 259 new permits at 213 locations (656 left out, 24 repeats). A second run added and changed
nothing.

| Stage | Result without a person |
| --- | --- |
| Collected and processed | 939 of 939 rows (100%), 0 failed |
| Classified | 259 of 259 (100%) |
| Researched locations with a business identified | 25 of 131 (19%) |
| ...with a published phone | 24 of 131 (18%) |
| Locations rejected automatically | 97 of 213 (46%) |
| Ready for a phone call | 8 of 213 (4%) |
| Need your decision (sources conflict) | 14 of 213 (7%) |
| Waiting: nothing says who is there | 94 of 213 (44%) |
| **Qualified** | **0 (0%)** |
| Matched and reported | 0, as nothing qualified |

End to end on real data: **0%**. In the test with made-up data, the one permit that a person verified was matched and
emailed (to a stand-in service) with no further action.

No person has checked any of the 8. The listed business may be the previous tenant, and some are unlikely cleaning
prospects.

## Lead supply

| Source of permits | Worth a call | Per month |
| --- | --- | --- |
| Map service, about six months | 8 | about 1.3 |
| Eleven monthly spreadsheets (M28) | 19 | about 1.7 |

These are before any call. Some calls will fail, so qualified leads will be fewer.

## Why a person is still needed, and the decision for you

Requirement 6, a working phone or email, counts only after a phone call or an email reply; the database enforces it.
Approval is mandatory (SPEC 4.5). Requirements 1 and 4 (business name and type) also rest on listings nobody has
confirmed. The other requirements come from the permit, or can be drafted.

| Policy | Automatic leads measured here | Main risk | What customers would have to be told |
| --- | --- | --- | --- |
| **A. Keep the nine as they are** (recommended) | 0 | None new | Nothing changes |
| B. Accept a published phone when the permit names the business and a listing agrees | 0 (spreadsheets: 2) | Number is stale or wrong | "Contact details are as published. We have not called them." |
| C. Also accept a listing at the address alone | 8 | The business has moved out | The above, plus "it may be a previous tenant." |

**Recommendation: A.** B adds almost nothing. C sells unchecked leads for about 1.3 a month, so the six-lead
guarantee would still be missed and still be credited. Revisit when supply is several times higher.

Nothing about requirements, the guarantee, pricing, Stripe or customer terms was changed.

What could raise supply, each needing your approval:

1. More counties (the largest effect, and a product change).
2. Reading businesses' own websites to confirm an address. It helps confirm, not discover; each site's terms and
   `robots.txt` would have to be honoured, a few seconds apart. It would still not be a human confirmation.
3. A paid business-data source. Not evaluated.

## Source terms

- **NPPES:** the [2007 notice](https://www.govinfo.gov/content/pkg/FR-2007-05-30/html/07-2651.htm) and CMS's
  [dissemination page](https://www.cms.gov/medicare/regulations-guidance/administrative-simplification/data-dissemination)
  make the data free and public and state no commercial restriction. The API's own limits page would not load; the
  pipeline asks once a second, weekly.
- **Overture:** CDLA Permissive 2.0, Apache 2.0 or CC0 by record;
  [attribution](https://docs.overturemaps.org/attribution/) is shown on the research screen.

## Cost and hosting

| Item | Needed | Cost |
| --- | --- | --- |
| Data sources | | $0 |
| GitHub Actions (runs the pipeline) | Free plan is enough | $0 within [about 2,000 minutes](https://docs.github.com/en/billing/concepts/product-billing/github-actions); a few minutes a day expected |
| Vercel | **Pro**: Hobby is [non-commercial only](https://vercel.com/docs/plans/hobby) | about $20 a month (not checked today) |
| Supabase | **Pro**: free projects [pause](https://supabase.com/docs/guides/platform/free-project-pausing) | about $25 a month (check) |
| Resend, Stripe | Existing | Plan limits and fees not checked |

Measured run time with listings already downloaded: under two seconds of database and network work. A run on GitHub
also installs the project and weekly downloads the listings; that has not been measured. GitHub may delay or skip a
scheduled run when busy.

## Before production

1. Decide the policy above, and whether supply is enough to sell at all.
2. Ask the county about commercial use.
3. Host Supabase and the app, apply migrations, set the secrets and `PIPELINE_ENABLED` (README, "Run the pipeline").
4. Run it by hand once on GitHub and check the Operations screen. The workflow has never run.
5. Configure email, then turn automatic delivery and matching on when you choose.
6. Live Stripe remains unapproved.

## Limits and not built

- Matching and report delivery have run only on made-up data.
- "Estimated operating costs" on screen counts pipeline minutes; hosting bills are not read.
- Website reading, phone or email verification by machine, and any AI step are not built.
- Research is redone when its inputs change, or after 90 days.

## Tests

| Suite | Result |
| --- | --- |
| Typecheck, lint, build | Passed |
| Unit | 493 passed |
| Database (pgTAP) | Passed |
| Integration | 1,208 passed |
| Browser, including the end-to-end pipeline | 152 passed |
| Accessibility sweep | 224 screen visits, no findings; every dialog check passed |

The end-to-end test runs the real script against stand-ins for the county, the listings and email. It covers
duplicate permits, two businesses at one suite, no business found, a source outage, a second simultaneous run,
repeated runs, no duplicate email, more eligible customers than spots, a company that never subscribed, and an
assignment you removed staying removed. Interrupted runs and permissions are covered by integration tests; failed
email delivery by the existing report tests.
