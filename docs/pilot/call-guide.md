# How to make the validation calls

Record results in [call-tracking.csv](call-tracking.csv), one row per business. Leave a cell blank if you did not find out. **Blank means unknown, not "no".**

## On each call

1. "Is this *business name*?"
2. "Are you at *address, suite*?"
3. "Are you moving in, expanding or remodelling there? Is that still going on?"
4. "Who arranges cleaning: someone at this location, or a head office?"
5. "What is the job title of the person to ask for?" Record the title, not the name.

If they ask why you are calling, say you are checking local business information for a service that introduces cleaning companies. Do not pretend to be anyone else. If they ask not to be contacted again, write that in the notes and stop.

## The verification standard

**Verified** means a real person responded **and** confirmed the business identity **and** the location. A voicemail, an automated menu, or a website listing does not count.

## Columns

| Column | What to enter |
| --- | --- |
| `reached_real_person`, `business_name_confirmed`, `location_confirmed`, `meets_verification_standard` | yes or no |
| `operating_at_this_address` | yes, no, not yet open, or unsure |
| `fits_target_customer` | yes, no, or unsure (medical, dental or office, buying its own cleaning) |
| `cleaning_opportunity_and_evidence` | one sentence, and how you know it |
| `meets_all_nine_requirements` | yes or no |
| `call_outcome` | reached, voicemail, no answer, wrong number, disconnected, or declined |
| `attempts`, `minutes_spent` | include failed attempts and time spent finding a better number |

## The nine requirements

A lead qualifies only with all of them: business name, business type, confirmed address, project type, permit issue date, permit number, a plausible cleaning opportunity with evidence, a verified business contact, and someone or a title to ask for. The permit already supplies the project type, issue date and number.
