# M34: customer demand and Fairfax permission

December 30, 2026. A research plan, a permission draft and a comparison. **No interview has happened, no request has been sent, and nobody has been contacted.** Pricing, the guarantee, qualification rules, counties and categories are unchanged.

## Bottom line

- **Demand: unknown.** No cleaning company has said what it would pay for.
- **Supply: not enough, as far as measured.** 0 qualified leads; 3 unverified calls in Loudoun.
- **Fairfax: not permitted today.** The county names no office that licenses its data, so the request asks who can.
- **Whether SiteSignal is commercially viable cannot be concluded yet.**

## 1. Research completed

| Done | Not done |
|---|---|
| Reviewed the [PRD](PRD.md), [handoff](../handoff.md), [M33 supply](m33-county-and-category-supply.md), [M33 results](m33-results.md), [M32](m32-lead-supply-validation.md), [M26](m26-lead-supply-analysis.md) | Customer interviews |
| Checked Fairfax's terms and contact routes on official pages | Permission request sent or answered |
| Interview guide, [results template](pilot/demand-interviews.csv), comparisons | Any call that verifies a lead |

## 2. Customer-demand research plan

**Who:** 5 to 10 commercial cleaning companies working in Loudoun or Fairfax, about 5 to 20 staff. Aim for at least two that clean medical space and two that do not. An adult or researcher finds and interviews them; 20 minutes each.

**Rules for the interviewer:** say this is research, that the service has no leads to sell yet and that any sample shown is invented. Ask what they did before asking what they would do. Do not pitch. Take no payment. Stop if asked. Keep names and filled sheets outside the repository; use a code (C1, C2…).

### Interview guide

**Their business**
1. Which counties and towns do you serve, and how far will you travel for a new account?
2. How did you win your last three accounts?
3. Do you pay for leads or directories now? What, how much, and was it worth it?

**Each category** (offices and medical; childcare and schools; fitness; personal care and wellness; restaurants and food; retail; warehouses and industrial)

4. Do you clean this kind of property today? If not, would you, and what stops you?
5. Would a business just moving in or renovating there interest you? Why or why not?

**The opportunity** (show one invented sample lead)

6. What would you do with this on Monday? What is missing?
7. Which of these must it have: named business, suite, move-in timing, phone or email, a confirmed decision-maker, size?
8. Would you accept it shared with up to 2 other cleaners? What would exclusive be worth to you, if anything?
9. How many a month would make it worth paying for? How few would make you cancel?

**Price** (ask before naming ours)

10. What would you pay a month, or per lead, and for how many?
11. Our planned offer is $99 the first month, then $150, with at least 6 qualified leads a period. Reaction?
12. Would you join a paid trial once leads exist? What would you need to see first?
13. May we come back to you? Who else should we ask?

### Scoring what you hear

| Level | What happened | Counts as willingness to pay? |
|---|---|---|
| 0 | Not interested | No |
| 1 | "Sounds interesting" | No |
| 2 | Named a price they would consider | No |
| 3 | Shows they already pay for something like it, and agrees to a trial at a stated price | Intent only |
| 4 | Has paid for SiteSignal | **Yes**. Not possible until selling is approved |

### Results template

One row per company and category in [demand-interviews.csv](pilot/demand-interviews.csv). Summarise like this:

| Category | Asked | Serve it | Want new or renovation | Level 3 | Price range named | Shared accepted | Leads expected | Area |
|---|---:|---:|---:|---:|---|---|---|---|
| Offices and medical | | | | | | | | |
| Childcare and schools | | | | | | | | |
| Fitness | | | | | | | | |
| Personal care and wellness | | | | | | | | |
| Restaurants and food | | | | | | | | |
| Retail | | | | | | | | |
| Warehouses and industrial | | | | | | | | |

**Proposed pass mark, to agree before the first interview:** at least 5 interviews; 3 or more reach level 3 for the same categories and area; and the leads they expect can be supplied from section 4.

## 3. Fairfax commercial-use permission

### What the county says

- Dataset: [Building Records PLUS](https://services1.arcgis.com/ioennV6PpG5Xodq0/arcgis/rest/services/Building_Records_PLUS/FeatureServer/0). Its item page refers to the GIS disclaimer.
- [Disclaimer](https://www.fairfaxcounty.gov/maps/disclaimer): "all rights are reserved"; reproduction is authorised "for internal or personal use".
- Public access is not commercial permission. M33 queried it for internal counts and saved no record. It is not integrated.

### Where to send it

| Route | Detail | Source |
|---|---|---|
| **First:** GIS and Mapping Services | [Email form](https://www.fairfaxcounty.gov/contact/MailForm.aspx?agId=100879), 703-324-2712, 12000 Government Center Parkway, Fairfax, VA 22035 | [GIS page](https://www.fairfaxcounty.gov/maps/) |
| If they redirect to records staff | Land Development Services, `LDSFOIA@fairfaxcounty.gov` | [LDS records](https://www.fairfaxcounty.gov/landdevelopment/lds-public-records) |

The LDS route answers records requests; a records release is not a licence. No page read names who may grant commercial use, and no licence or request form was found. The form was not opened, so check its length limit before pasting.

### Draft (not sent)

Subject: Request for written permission: commercial use of Building Records PLUS data

> Hello,
>
> I am building [company name], a small service that helps commercial cleaning companies find businesses that may be moving into or remodelling a space. Your GIS disclaimer authorises reproduction for internal or personal use. I am asking for written permission for commercial use. If another office grants this, please forward my request or tell me whom to ask.
>
> **Dataset:** Building Records PLUS public feature service (Building_Records_PLUS/FeatureServer/0): certificates of occupancy, commercial alterations and commercial new buildings.
>
> **Fields:** record ID, record type, status, issue date, address, unit, city, ZIP code and project name. I do not need personal contact details.
>
> **Access:** automated queries of the public service, at most once a day, a few pages of up to 2,000 records.
>
> **Storage and use:** records are kept in a private database with access controls, with the source noted. Staff use them to identify which business may be at an address, check it, and contact that business to confirm details. I would keep records while they are useful, or for whatever period you set, and delete them if permission ends.
>
> **What paying customers receive:** for selected records, the record number, issue date, address, project type, and the business name and published business contact we researched. A record goes to at most three customers. I would not resell or publish the dataset.
>
> **So far:** I have only counted records for internal evaluation and saved none.
>
> Please tell me: (1) whether this use is permitted; (2) what attribution or notice you require; (3) any limits on storage, redistribution, query frequency or contacting businesses; (4) any fee or licence agreement; and (5) how long the permission lasts.
>
> Thank you,
> [name], [company], [email], [phone]

## 4. Supply

### By stage (permits from about the last 180 days; locations, not leads)

| Stage | Loudoun, current categories | Loudoun with expanded categories | Loudoun plus Fairfax |
|---|---:|---:|---|
| Permit locations | 213 | 213 | 213 + 901 |
| Not ruled out | 114 | 163 | Fairfax not measured |
| Business identified (of those) | 12 | 21 | Not measured |
| Occupancy supported (county account or permit names it) | 5 | 8 | Not measured |
| Published contact | 7 | 13 | Not measured |
| Verified contact | 0 | 0 | 0 |
| Qualified, actual | **0** | **0** | **0** |

"Expanded" adds the 49 excluded locations in food, retail, personal care, schools, fitness and automotive. It is a what-if; none is added. Across all 213 Loudoun locations, 28 have a business named, whether or not it is served.

### Estimated calls a month (a scenario, never qualified leads)

| | Current categories | Expanded |
|---|---:|---:|
| Loudoun | 0.5 | 0.7 |
| Loudoun plus Fairfax | 2.6 | 3.7 |

From M33: Loudoun's present rate (3 calls from 114 in six months) applied to other locations, with Fairfax taken as 4.2 times Loudoun. Both lean optimistic.

### Verified supply needed under the six-lead guarantee

Each customer needs 6 different leads a month and a lead goes to at most 3 companies, so the minimum is the larger of 6 and 2 × customers.

| Customers | Qualified leads a month (minimum) | Calls needed if half qualify | If a quarter qualify |
|---:|---:|---:|---:|
| 1 | 6 | 12 | 24 |
| 3 | 6 | 12 | 24 |
| 5 | 10 | 20 | 40 |
| 10 | 20 | 40 | 80 |

The two conversion rates are assumptions; none is measured. The minimum assumes every lead fits every customer's area and specialty. Customers who differ need more, up to 6 each.

## 5. Business models (none implemented or chosen)

Appeal is a guess until the interviews.

| Model | Operating difficulty | Likely appeal | Risks |
|---|---|---|---|
| A. Subscription with 6 qualified leads (current) | High: needs steady verified supply every month | Clear promise, low risk to the customer | Short months are refunded in full after the research is paid for |
| B. Lower volume, no guarantee | Medium: same research, no monthly floor; needs billing, copy and terms changes | Easier to try at a lower price; weaker promise | Churn if months are thin; revenue per customer may not cover research |
| C. Pay per qualified lead | Medium to high: new billing, disputes over each lead | Pay only for what arrives | Uneven revenue; arguments over "qualified". At today's price, 6 leads for $150 is $25 a lead |
| D. Category packages | High: thinner supply in each category, more rules | Fits specialists | Splitting a small supply makes shortfalls more likely |
| E. Waitlist until supply is proven | Low: the app already collects county waitlists | Honest, but nothing to buy | No revenue; interest fades |

**Suggestion, for your decision:** follow E while testing demand, and do not sell A until calls show the supply. Revisit A, B and C with interview results and a measured conversion rate.

## 6. What is still missing

| Missing | Without it, this cannot be concluded |
|---|---|
| 5 to 10 interviews | Which categories, price, shared or exclusive, area, volume |
| Calls on the 3 Loudoun locations | Conversion, time and cost per qualified lead |
| Fairfax's written answer | Whether Fairfax can be used at all |
| Loudoun's written answer | Whether today's source is safe to sell from |
| Fairfax identification test (only after permission) | How much supply it really adds |
| Time per researched location | Whether any price covers the work |

Three calls are too few to set a conversion rate. They are a first reading.

## Recommended next milestone

**M35: run the validation, not build.** An adult or researcher interviews 5 to 10 cleaners and makes the 3 calls with a timer; you send the Fairfax and Loudoun requests. Agree the pass mark first. Then decide: continue, change the model, or stop.
