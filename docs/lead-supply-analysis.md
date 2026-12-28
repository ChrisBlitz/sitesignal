# Can permits supply six qualified leads a month?

Loudoun County building permits, January to November 2026. Prepared December 28, 2026.

## Answer

**Not shown, and not safe to promise on this source as things stand.**

- Permits that clearly point to an office, medical or dental business at a location average **6.0 new locations a
  month**, and ranged from 2 to 9. That is the raw count before any lead has been checked.
- The guarantee needs six **qualified** leads. Reaching it depends on the 11.9 locations a month whose permit does
  not say what the business is. How many of those are offices or clinics is unknown.
- **A medical-only cleaning company** has 2.3 clearly medical or dental locations a month (0 to 4). Those alone
  cannot meet six.

No conversion rate is assumed anywhere below. A permit is not a lead.

## What the data shows

| Step | Count |
|---|---|
| Rows in eleven monthly reports | 7,323 |
| Commercial building permits | 2,893 |
| Work classes that can come before a business moves in | 2,340 |
| Not residential, data center or temporary structures | 793 |
| Issued (not in review or on hold) | 781 |
| **Distinct locations (address and unit)** | **596** |

Each of the 596 locations, read and sorted by its permit description:

| Group | Locations | Per month |
|---|---|---|
| Medical or dental | 25 | 2.3 |
| Office or professional | 41 | 3.7 |
| Business use not stated ("tenant fit-up", "new tenant") | 131 | 11.9 |
| Other business use (retail, food, fitness, auto, schools, government, data) | 239 | 21.7 |
| Not a new or changed tenant space (equipment, roofs, repairs, shells) | 160 | 14.5 |

About 192 of the "other business use" locations are commercial businesses; about 47 are schools, government or data
facilities. This split comes from a keyword match and is approximate.

By month, counting a location in the month it first appears:

| 2026 | Jan | Feb | Mar | Apr | May | Jun | Jul | Aug | Sep | Oct | Nov |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Medical or dental | 2 | 3 | 0 | 2 | 4 | 2 | 2 | 4 | 4 | 0 | 2 |
| Office or professional | 4 | 4 | 2 | 2 | 5 | 5 | 7 | 3 | 2 | 3 | 4 |
| Use not stated | 13 | 5 | 18 | 12 | 16 | 17 | 14 | 11 | 10 | 7 | 8 |
| **All three** | **19** | **12** | **20** | **16** | **25** | **24** | **23** | **18** | **16** | **10** | **14** |

**Businesses.** Permits name the contractor as applicant far more reliably than the future occupant. Of the 66 clear
medical and office locations, 24 name an occupying business in the description (23 distinct names). For the rest, the
business has to be found by research, so the number of unique businesses cannot be counted from permit data.

## What the guarantee would require

A lead goes to at most three companies and each company needs six different ones, so with `N` similar customers you
need about `2N` qualified leads a month, and never fewer than 6.

For a company that does both office and medical cleaning, if **every** unstated location were an office or clinic
(the most favourable case, which is certainly too high):

| Customers | Qualified leads needed a month | Share of candidates that must qualify, average month (17.9) | Worst month (10) |
|---|---|---|---|
| 1 to 3 | 6 | 34% | 60% |
| 5 | 10 | 56% | 100% |
| 10 | 20 | more than exist | more than exist |

The real shares needed are higher than these. A candidate qualifies only with all nine requirements, including a
real person confirming the business and location. Nothing here measures how often that succeeds.

Older permits can give a new customer a first few months of leads, but each company needs six it has not had before
every month, so the steady state depends on the monthly flow.

## What would settle it

**A research pilot.** Take one recent month's candidates (10 to 25 locations; use two or three months for about 50),
research each as if it were a real lead, and record:

1. how many reach all nine requirements,
2. how many of the "use not stated" ones turn out to be offices or clinics,
3. the time spent on each.

This needs real phone calls and replies, so it cannot be done from the data. It should happen before you sell the
guarantee, and ideally before M8 fixes the research screen's design.

**Ways to widen supply**, each a business decision for you:

- Serve more business types. Retail, food, fitness, childcare, auto and similar add about 17 locations a month, but
  the product and the specialties today cover only office and medical.
- Add Fairfax County.
- Do not sell to medical-only cleaners until the pilot shows enough supply.
- Revisit the six-lead minimum.

## Method

1. Source: the county's monthly Excel files from
   [Issued Building Permit Reports](https://www.loudoun.gov/1164/Issued-Building-Permit-Reports), January to November.
2. Kept "Building (Commercial)" permits in these work classes: Tenant Fit-Up, Alteration, Change of Use, Occupancy
   Only, Addition, New Construction.
3. Dropped multi-family, single-family, other residential, data center and temporary structure types, and permits
   still in review or on hold.
4. Grouped permits at the same address and unit into one location.
5. Sorted all 596 locations by reading the description. The medical and office ones were then reread with more text.

[lead-supply-labels.csv](lead-supply-labels.csv) lists each location by its first permit number and group, so you can
spot-check the sorting against the county's files.

## Limitations

- **One reader, an AI, sorted the descriptions, with no second review.** The first pass used roughly the first 125
  characters of up to two descriptions per location. Expect some misplaced entries, especially between "not stated"
  and the other groups.
- Nothing was checked against the businesses themselves: no calls, visits or web lookups.
- Eleven months of one year. December is incomplete and earlier years were not read, so seasonal and year-to-year
  change is unknown.
- Grouping by address merges different businesses that share an address without a unit, and can split one place
  written two ways.
- The work classes and exclusions are judgement calls. Some real opportunities may sit in the excluded ones.
- A permit's issue date is not a move-in date, so some locations may be months from needing a cleaner.
