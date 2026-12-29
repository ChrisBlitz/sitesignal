import { z } from "zod";
import { DIMENSIONS, METHODS, OUTCOMES, VALUE_TAGS, type Dimension, type Method, type Outcome } from "@/lib/verification/status";
import { isBlank } from "./text";

/** Records can't be edited, so erasing a contact could never reach one written here. */
export const holdsContact = (text: string): boolean =>
  /[^\s@/]+@[^\s@/]+\.[a-z]{2,}/i.test(text) ||
  /(^|[^0-9])(\+?1[ .-]?)?(\([0-9]{3}\)|[0-9]{3})[ .-]?[0-9]{3}[ .-]?[0-9]{4}([^0-9]|$)/.test(text);

const NO_CONTACT = "Leave phone numbers and email addresses out. Record them as contacts instead.";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .refine((value) => !holdsContact(value), NO_CONTACT)
    .default("");

const keys = <K extends string>(labels: Record<K, string>) => Object.keys(labels) as [K, ...K[]];

export const recordSchema = z
  .object({
    dimension: z.enum(keys<Dimension>(DIMENSIONS)),
    outcome: z.enum(keys<Outcome>(OUTCOMES)),
    method: z.enum(keys<Method>(METHODS)),
    spokeWith: text(100),
    nameSeen: text(200),
    addressSeen: text(200),
    suiteSeen: text(50),
    contactType: z.enum(["", "phone", "email"]).default(""),
    sourceUrl: text(2000).refine((value) => value === "" || /^https?:\/\/\S+$/i.test(value), "Enter a link that starts with https://."),
    note: text(500),
    observedOn: z.iso.date("Enter the date of the check."),
  })
  .superRefine((v, ctx) => {
    const need = (failed: boolean, path: string, message: string) => {
      if (failed) ctx.addIssue({ code: "custom", path: [path], message });
    };
    const positive = v.outcome === "confirmed" || v.outcome === "supported";
    need(v.outcome === "confirmed" && v.method === "public_source", "outcome", "A website or listing can't confirm anything. Choose “Supported by a source”.");
    need(v.outcome === "confirmed" && v.method !== "public_source" && isBlank(v.spokeWith), "spokeWith", "Say the role of the person who answered.");
    need(v.method === "other_human" && isBlank(v.note), "note", "Say how you checked.");
    need(v.method === "public_source" && !v.sourceUrl, "sourceUrl", "Add the link.");
    need((v.outcome === "conflicting" || v.outcome === "rejected") && isBlank(v.note), "note", "Say what disagrees.");
    need(v.dimension === "business" && positive && isBlank(v.nameSeen), "nameSeen", "Enter the name they gave.");
    need(v.dimension === "contact" && positive && !v.contactType, "contactType", "Choose phone or email.");
  });

export const assessmentSchema = z.object({
  tags: z.array(z.enum(keys(VALUE_TAGS))).min(1, "Choose at least one."),
  rationale: text(500).refine((value) => !isBlank(value), "Say what this rests on."),
  source: z.enum(["researcher", "customer_feedback"]),
});

/** One permit number per line, or separated by commas. */
export const numbersSchema = z
  .string()
  .transform((value) => [...new Set(value.split(/[\s,;]+/).filter(Boolean))])
  .pipe(z.array(z.string().max(60)).min(1, "Enter at least one permit number.").max(100, "Add 100 at most at a time."));
