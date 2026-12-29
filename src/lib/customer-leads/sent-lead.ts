import { z } from "zod";

const text = z.string().default("");

/** The copy of a lead as it was sent. Older copies may lack newer fields. */
export const sentLeadSchema = z.object({
  businessName: text,
  businessType: text,
  permitNumber: text,
  authority: text,
  sourceUrl: text,
  address: text,
  city: text,
  county: text,
  state: text,
  projectType: text,
  issueDate: text,
  description: text,
  reason: text,
  evidenceSource: text,
  evidenceDetail: text,
  evidenceConfirmedAt: z.string().nullish(),
  reviewedAt: z.string().nullish(),
  askForTitle: text,
  details: z
    .record(
      z.string(),
      z.object({ value: text, source: text, verifiedOn: z.string().nullish() }),
    )
    .default({}),
  contacts: z
    .array(z.object({ type: z.enum(["phone", "email"]), value: text, checkedAt: z.string().nullish() }))
    .default([]),
});

export type SentLead = z.infer<typeof sentLeadSchema>;

/** A dialable link: digits, with any extension left for the person to key in. */
export function telHref(phone: string): string {
  const main = phone.split(/(?:ext\.?|extension|x)/i)[0];
  return `tel:${main.replace(/[^0-9+]/g, "")}`;
}

/** Only web links are followed, whatever a stored copy says. */
export const webLink = (url: string) => (/^https?:\/\//i.test(url) ? url : null);
