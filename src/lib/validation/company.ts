import { z } from "zod";
import { EMPLOYEE_RANGES, SPECIALTIES, type EmployeeRange, type Specialty } from "@/lib/domain";
import { emptyOrVisible, INVISIBLE_MESSAGE, isBlank } from "@/lib/validation/text";

/** A web address as people type it, stored with its scheme. Null when it isn't one. */
export function normalizeWebsite(value: string): string | null {
  const text = value.trim();
  if (!text) return "";
  // "//host" would otherwise be read as a host with the scheme supplied.
  if (/\s/.test(text) || text.startsWith("/")) return null;
  const full = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  if (!isWebLink(full)) return null;
  const { hostname, username, password } = new URL(full);
  return hostname.includes(".") && !username && !password ? full : null;
}

/** Only these are ever made into links, whatever is stored. */
export function isWebLink(value: string): boolean {
  if (!/^https?:\/\//i.test(value)) return false;
  return URL.canParse(value);
}

const keys = <T extends string>(record: Record<T, unknown>) => Object.keys(record) as [T, ...T[]];

export const companySettingsSchema = z
  .object({
    name: z
      .string()
      .trim()
      .max(200, "Use 200 characters or fewer.")
      .refine((value) => !isBlank(value), "Enter your company name."),
    website: z
      .string()
      .trim()
      .max(190, "Use 190 characters or fewer.")
      .refine(emptyOrVisible, INVISIBLE_MESSAGE)
      .transform((value, context) => {
        const website = normalizeWebsite(value);
        if (website !== null) return website;
        context.addIssue({ code: "custom", message: "Enter a web address, like example.com." });
        return z.NEVER;
      }),
    phone: z
      .string()
      .trim()
      .max(40, "Use 40 characters or fewer.")
      .refine(emptyOrVisible, INVISIBLE_MESSAGE)
      .refine(
        (value) => value === "" || (/^[\d\s().+x-]+$/i.test(value) && value.replace(/\D/g, "").length >= 10),
        "Enter a phone number with its area code.",
      ),
    employeeRange: z.union([z.literal(""), z.enum(keys<EmployeeRange>(EMPLOYEE_RANGES))]),
    counties: z.array(z.uuid()).max(50),
    waitlist: z.array(z.uuid()).max(50),
    specialties: z
      .array(z.enum(keys<Specialty>(SPECIALTIES)))
      .min(1, "Choose at least one kind of cleaning."),
  })
  .refine((values) => values.counties.length + values.waitlist.length > 0, {
    path: ["counties"],
    message: "Choose at least one county, or join a waitlist.",
    // Report this alongside the other problems, not only once they are fixed.
    when: () => true,
  });

export type CompanySettings = z.input<typeof companySettingsSchema>;

export const blockReasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(500, "Use 500 characters or fewer.")
    .refine((value) => !isBlank(value), "Give a reason."),
});
