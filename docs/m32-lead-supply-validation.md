# M32: lead supply validation

December 30, 2026. Desk research only: nobody was contacted, nothing was sent, and no code changed. Business names and numbers are kept outside the repository (`~/sitesignal-pilot/m32/`).

## Bottom line

- **Of the 7 "worth a call" locations, the desk evidence supports 2 (one only weakly), leaves 1 uncertain and rules out 4.**
- **Nothing is verified.** No person at any business has confirmed anything.
- **Qualified leads: still 0.**
- **Measured capacity supports no paying customer under the six-lead guarantee.**

No business was contacted and no permission request was sent. Guarantee, pricing and qualification rules are unchanged.

## How to read the evidence

| Label | Means |
|---|---|
| Page read | A public page was opened and says this. It shows what was published, not what is true today |
| Search result only | Seen in a search summary or listing; the page itself was not read |
| Permit record | The county's permit says this |
| Inference | A conclusion drawn from the above, which could be wrong |

## 1. The seven locations

| Permit | Desk finding | What was seen (label) | What stays unknown | M31 occupancy status |
|---|---|---|---|---|
| BLDC-2026-038765 | **Supported** | Business's own website gives this suite (page read). Permit says an existing tenant is reducing space (permit record) | Whether that tenant is this business | Likely |
| BLDC-2026-038778 | **Supported, weakly** | Company branch page lists the suite (search result only; the page refused to load) | Confirm the listing and the fit-out | Unknown |
| BLDC-2026-035727 | **Uncertain** | Directories show the business closed or temporarily closed (search result only) | Whether it is still there | Unknown |
| BLDC-2026-051346 | **Ruled out** | Business announced a move to another building (page read) | Who is in the space now | Outdated |
| BLDC-2026-052778 | **Ruled out** | Practice's own website: permanently closed, retired December 31, 2025 (page read) | Who the new layout is for | Outdated |
| BLDC-2026-030254 | **Ruled out (inference)** | Business's own website gives a facility in another town and not this address (page read) | It could still hold this suite | Unknown |
| BLDC-2026-046109 | **Ruled out (inference)** | Permit describes a worship space (permit record); the match is a fitness studio | Which congregation it is | Outdated |

"Supported" means the business appears to be at the address. It does not show a cleaning opportunity, a working contact or who decides; only a call or reply does.

**Uncontacted candidates:** the 2 supported, the 1 uncertain, and 1 business found while checking (its own announcement, page read, says it was moving into a building with permits; no permit number is confirmed, so it cannot be a lead). None is a lead. They are on a private call sheet.

**What this says about the software** (not changed; each needs your approval):

1. All three "Outdated" locations were ruled out. They should go to exceptions, not to calls.
2. A permit description can contradict the match (worship space) and nothing checks it.
3. A directory keeps closed and moved businesses, and nothing catches it.
4. A pet prosthetics maker was counted as a medical office.

Seven is a small sample, checked by one AI researcher from public pages and search results.

## 2. Permissions

Three request letters are drafted in [m32-permission-requests.md](m32-permission-requests.md). **None sent.** No office publishes a licensing route, so allow for slow or no replies.

## 3. Additional supply (nothing here is counted)

| Source or change | What was measured | Catch |
|---|---|---|
| More business types | 65 of 213 locations were dropped as a type not served (49 from the permit, 16 from the business found) | The largest group, but it needs a new specialty: your decision. Each would still need identifying and a call |
| Company move announcements | 1 candidate found by chance while checking the seven | Manual; still needs a permit number (possibly BLDC-2026-019589) |
| A longer permit window | That possible permit is from June, just outside 180 days | How old a permit may be is a product decision. Extra yield not measured |
| County New Business Accounts | 497 in July to September; 84 have a suite | Includes every kind of business. No permit, so not a lead under current rules |
| New NPPES organisations | 91 since July 1; 35 with a suite | Mixed types (home care, transport). No permit, same rule |
| Occupancy-only permits | Already included (34 locations) | No extra supply |
| Virginia health licence downloads | Not assessed | |
| Fairfax | 173 occupancy certificates and 176 commercial alterations in November 2026 (rows, not locations) | **Not permitted** without written permission; conversion rate unmeasured |

## 4. Capacity

Loudoun, last 180 days (about 5.9 months):

| Step | Total | Per month |
|---|---:|---:|
| Permit locations | 213 | 36 |
| Not ruled out | 115 | 19 |
| Automation says worth a call | 7 | 1.2 |
| Supported at the desk (uncertain one included) | 2 to 3 | 0.3 to 0.5 |
| Qualified | 0 | 0 |

The 11 conflicts and 92 unidentified locations were not examined here, so people could find more. The [first pilot](lead-supply-pilot.md)'s manual research suggested 1 to 5 medical or office leads a month, before any calls.

**Customers supported.** Each needs 6 different leads a month; each lead goes to at most 3 companies. With L qualified leads a month, the number of customers is 0 if L is under 6, otherwise L ÷ 2 rounded down. This assumes every lead fits every customer's area and specialty, so the real figure is lower.

| Qualified leads a month | Customers |
|---:|---:|
| Under 6 | 0 |
| 6 | 3 |
| 10 | 5 |
| 20 | 10 |

Reaching 3 customers means qualifying about **6 of the 19** open locations every month (32%). Automation currently gets 2 or 3 of 115 to the point of a supported call (2 to 3%).

| County | Demonstrated qualified leads a month | Customers |
|---|---|---|
| Loudoun | 0 (unmeasured until calls are made) | 0 |
| Fairfax | Unmeasured; data not permitted | 0 |
| Others | Unmeasured; terms not readable | 0 |

## Next recommended software task

Send locations with an "Outdated" occupancy status to the exception list instead of "worth a call". Not implemented. It rests on three cases, and needs its own change with tests.

## Next

1. An adult or researcher makes the calls, timing each. This gives the first real conversion rate.
2. Send the permission requests.
3. Time-box manual identification of 20 unidentified locations, to measure what a person adds.
4. Then decide: keep, change or drop the guarantee, and whether to add business types.
