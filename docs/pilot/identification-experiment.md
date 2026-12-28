# Experiment: can unidentified permits be identified?

Researched 28 December 2026. Records: [identification-experiment.csv](identification-experiment.csv). The original pilot files are unchanged.

## Method

10 of the 36 unidentified permits, drawn at random (seed 20261229) in proportion to permit group: 1 medical or dental, 2 office, 7 use not stated. Deeper research than the first pass: 17 further web searches, plus the applicant company recorded on the county permit, which the first pass did not use.

## Observed

| Finding | Count of 10 |
| --- | --- |
| Occupant identified | 3 |
| Occupant likely | 3 |
| Two possible businesses, cannot tell which | 1 |
| Not identified | 3 |

| Permit group | Sampled | Identified or likely | Clear medical or office target |
| --- | --- | --- | --- |
| Medical or dental | 1 | 1 | 1 |
| Office | 2 | 2 | 1 |
| Use not stated | 7 | 3 | 0 (1 more if the ambiguous one resolves) |

Of the 6 identified or likely: 2 are clear targets (a medical practice and a real estate office), 2 need your judgment (a moving company, a bank branch), and 2 are not targets (a deli, a church).

**No occupant has been confirmed by contact, so none of these is a lead.**

## Who is who on a permit

- **Applicant** is whoever filed. It was recorded on 9 of the 10. In 7 of those it was a contractor, design firm or permit expediter (several judged from the name). In 2 it was the occupant itself. Never treat it as the occupant without checking.
- **Property owner** is not in the county's public map layers. It is recorded only where a landlord's own page showed it.
- **Tenant** (who holds the lease) was not established for any.
- **Occupant** is the business actually using the space, and the only one that matters for a lead.

## Time and cost

Minutes in the file are **my assumptions about a person doing this, not measurements**: about 5 to 15 to identify where it worked, 30 or more where it did not, and about 10 to 15 to verify by phone. Fill in `actual_minutes` to replace them. Cost per qualified lead cannot be worked out until there are qualified leads.

## What this suggests, tentatively

- The first pass understated how often an occupant can be named. It did one search per address and ignored the applicant column.
- Naming more occupants did not add many clear targets among permits that do not state the use.
- Seven or ten permits per group is far too few for a percentage. Treat these as directions to test.

## One correction to check in the pilot

A search summary of CloseKnit's own pages says Comprehensive Primary Care (pilot #3) is now a CloseKnit practice. If so, pilot #3 and experiment #2 are two sites of one company. Confirm on the #3 call.

## How the results will be analysed

Fixed now, before any call, so the measures cannot be chosen to suit the answer.

| Measure | Counted as |
| --- | --- |
| Operating at the permit address | confirmed by contact, out of the named businesses called |
| Meets all nine requirements | out of all called, and separately out of all 50 |
| Reached and verified | meets the verification standard, out of all called |
| Research time per qualified lead | all minutes, including failures, divided by qualified leads |
| Do unidentified permits add supply | qualified leads from this experiment, out of 10 |
| Qualified leads per month | by permit group, applied to monthly permit volume, shown as a range |
| Six per customer per month | compared with `max(6, 2 × customers)` new leads a month |
| Target customer | share of qualified leads that are medical, dental or office and buy their own cleaning |

Observed counts, estimates and assumptions will be shown separately. With about 11 calls and 10 permits, a percentage can easily be wrong by 25 to 30 points either way.
