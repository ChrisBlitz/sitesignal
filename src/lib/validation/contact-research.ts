import { z } from "zod";
import { CONTACT_KINDS, CONTACT_ROLES, FLAGS, LINKED_SOURCES, SOURCE_KINDS } from "@/lib/contacts/status";
import { isValidContactValue } from "./contact";
import { isBlank } from "./text";

const keys = <T extends object>(value: T) => Object.keys(value) as [keyof T & string, ...(keyof T & string)[]];
const short = z.string().trim().max(200, "Use 200 characters or fewer.").default("");
const reason = z.string().trim().max(500, "Use 500 characters or fewer.").default("");
const checkbox = z.string().optional().transform((value) => value === "on");

const source = {
  sourceKind: z.enum(keys(SOURCE_KINDS)),
  sourceUrl: z
    .string()
    .trim()
    .max(2000, "Use 2000 characters or fewer.")
    .refine((value) => value === "" || /^https?:\/\/\S+$/i.test(value), "Enter a link that starts with https://.")
    .default(""),
  namesLocation: checkbox,
  statesTitle: checkbox,
  observedOn: z.iso.date("Enter the date you saw it."),
};
const needsLink = (v: { sourceKind: string; sourceUrl: string }) =>
  !(LINKED_SOURCES as string[]).includes(v.sourceKind) || Boolean(v.sourceUrl);
const LINK = { path: ["sourceUrl"], message: "Add the link." };

export const sourceSchema = z.object(source).refine(needsLink, LINK);

export const contactSchema = z
  .object({
    kind: z.enum(keys(CONTACT_KINDS)),
    value: z.string().trim().max(254, "Use 254 characters or fewer."),
    jobTitle: short,
    role: z.enum(keys(CONTACT_ROLES)),
    personId: z.union([z.uuid(), z.literal("")]).default(""),
    locationOnly: checkbox,
    ...source,
  })
  .refine(needsLink, LINK)
  .superRefine((v, context) => {
    const issue = (message: string) => context.addIssue({ code: "custom", path: ["value"], message });
    if (v.kind === "person") {
      if (isBlank(v.value)) issue("Enter their name.");
    } else if (!isValidContactValue(v.kind, v.value)) {
      issue(v.kind === "phone" ? "Enter a 10-digit phone number." : "Enter an email address.");
    }
  });

export const flagSchema = z
  .object({ flag: z.enum(keys(FLAGS)), reason })
  .refine((v) => !isBlank(v.reason), { path: ["reason"], message: "Say why." });

export const searchSchema = z.object({
  status: z.enum(["nothing_found", "found", "to_research"]),
  recheckOn: z.union([z.iso.date("Enter a date."), z.literal("")]).default(""),
  note: reason,
});
