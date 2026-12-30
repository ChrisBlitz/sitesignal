# M33: research accuracy and the call list

December 30, 2026. No business was contacted. Qualification rules, business types, pricing and the guarantee are unchanged.

## Before and after

The M32 sample, rebuilt twice from the same cached source files (Loudoun permits of the last 180 days, 213 locations). Only the code differs.

| Locations | Before | After |
|---|---:|---:|
| Worth a call | 7 | **3** |
| Needs review | 11 | 14 |
| Waiting for information | 97 | 97 |
| Rejected automatically | 98 | 99 |
| Qualified | 0 | 0 |

| Permit | M32 desk finding | Before | After | Why it moved |
|---|---|---|---|---|
| BLDC-2026-038765 | Supported | Call | Call | |
| BLDC-2026-038778 | Supported, weakly | Call | Call | |
| BLDC-2026-035727 | Uncertain | Call | Call | Nothing in the held data says it closed |
| BLDC-2026-051346 | Ruled out | Call | Review | Listings over a year old |
| BLDC-2026-052778 | Ruled out | Call | Review | Listings over a year old |
| BLDC-2026-030254 | Ruled out | Call | Review | Animal business filed as medical |
| BLDC-2026-046109 | Ruled out | Call | Rejected | The permit is for a worship space |

**Do not read this as accuracy.** The rules were written from these seven cases, so of course they fit them. Whether they hold on other locations is unmeasured, and none of the 3 remaining calls is verified.

## The rules that decide what is worth investigating

| Step | Rule | Change |
|---|---|---|
| Permit words | Residential, no tenant space, no tenant yet and unserved businesses are excluded; mixed signals stay, at low confidence | "Worship" added beside "church" |
| Address match | Same number and street, and the same ZIP code or town; never another suite | None |
| Listings | Permanently closed places and deactivated registry entries are dropped | None; now tested |
| Business websites (off by default) | Counted only if the page states the permit's address | It must now state the permit's town. It did not before: the town was assumed |
| Grade | Conflicting sources go to review | None |
| Business type | Unserved types are rejected | None |
| Age of evidence | All listings over a year old and no county account at the suite | **Now review, not a call** |
| Name against category | A pet, animal or veterinary name filed as medical | **Now review** |
| Call list | A current, supported match of a served type (or one the permit names) with a published contact | As above |
| Confirmed | Only a lead you approve is qualified | None |

The three states stay separate: **qualified** (confirmed by you), **call** (unconfirmed, nothing known against it) and **review** (something is doubtful). The overview task for review now links to Operations, which shows the reason for each.

## Still not caught

- A closed business that a directory still shows as open with a recent date (BLDC-2026-035727 may be one; the M32 practice that had closed was also shown as open by map data).
- A business that moved while its listing stays recent.
- A single directory listing with unknown occupancy still reaches the call list. Requiring a second source would also have removed a supported location, so it was not changed.
- "Temporarily closed" places are kept (5 in the current map release).
- The town rule misses a website that writes a different mailing town from the permit's.

## Checks

Typecheck, lint and production build pass. Unit tests: 553 (12 new, for closed, relocated, wrong-town and wrong-business-type cases, on invented data). Database tests pass; integration: 1222; browser: 153 with two workers.

The 17 websites that matched before were read again under the town rule: all 17 still match, so that fix changes nothing in this sample.

## Next

Not more software. Validate a broader customer niche and lead supply: call the 3, then test which other business types would add supply before adding any.
