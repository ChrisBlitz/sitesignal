# Data source permission register

Checked December 30, 2026. Not legal advice. "Unconfirmed" means nothing found forbids the use and nothing found grants it: ask before selling what comes from it.

| Source | Used for | Commercial use | Attribution | Storage and limits | Status | Open question |
|---|---|---|---|---|---|---|
| Loudoun permit map service (LandMARC Permits Issued) | Permits | **Unconfirmed**. No restriction found | County named as authority on each permit | Public, no login; one paged query a day | In use | Ask the county in writing |
| Loudoun monthly permit spreadsheets | Permits (manual upload) | **Unconfirmed** | Same | Downloaded by a person | In use | Same request |
| Loudoun Active and New Business Accounts | Who holds an account at a suite | **Unconfirmed**. No restriction found; the county protects most other business tax data | County named | Two files, weekly, 10 s apart; robots.txt allows. Only permit buildings stored; includes home-based individuals | In use | Business Tax Division, 703-777-0260 |
| Overture Maps places | Business listings | Each provider has its own licence: CDLA Permissive 2.0, Apache 2.0 (Foursquare) or CC0 | **Required**: provider attribution; the Foursquare notice; "Overture Maps Foundation" | Licences stored with each listing | In use | Show the attribution wherever listing data reaches a customer ([attribution](https://docs.overturemaps.org/attribution/)) |
| NPPES NPI Registry | Medical listings | **Unconfirmed**. No terms found on the [API page](https://npiregistry.cms.hhs.gov/api-page) (it did not render) or the [download page](https://download.cms.gov/nppes/NPI_Files.html) | None stated | Queried per ZIP, weekly | In use | Confirm with CMS |
| Businesses' own websites | Address, phone, email | **Unconfirmed**, and each site has its own terms, which are not read | Source link kept | robots.txt obeyed; 3 pages a site; 1 s between sites | **Off** (`RESEARCH_WEBSITES=1` turns it on) | Decide whether to use it at all: it added little |
| Fairfax County permits | Nothing | **Not permitted**: "internal or personal use" | — | — | Not integrated | Written permission |
| Prince William permits | Nothing | **Unconfirmed**. Disclaimer says nothing on reuse; terms page and permit portal refused access | — | — | Not integrated; no dataset found | — |
| Arlington permits | Nothing | **Not permitted** by the website terms without written permission; API coverage unclear | — | No address field | Not integrated | Written permission |

Customer reports carry business names and contacts that an admin put on a lead. Overture's attribution is shown on the admin research screens only, so add it to customer reports before using an Overture-derived fact there.
