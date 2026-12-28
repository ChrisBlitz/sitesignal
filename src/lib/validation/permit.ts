import { z } from "zod";
import { dayOf, isDay } from "@/lib/dates";
import { PROJECT_TYPES, type ProjectType } from "@/lib/domain";
import { PERMIT_STATUSES, type PermitStatus } from "@/lib/ui/statuses";
import { emptyOrVisible, INVISIBLE_MESSAGE, isBlank } from "./text";

/** The database refuses anything earlier too. */
export const EARLIEST_ISSUE_DATE = "2000-01-01";

export const PROJECT_TYPE_KEYS = Object.keys(PROJECT_TYPES) as [ProjectType, ...ProjectType[]];

/** Trimmed, with runs of spaces collapsed, so near-identical entries match. */
const line = (required: string, max: number) =>
  z
    .string()
    .transform((value) => value.trim().replace(/\s+/g, " "))
    .pipe(
      z
        .string()
        .max(max, `Use ${max} characters or fewer.`)
        .refine((value) => !isBlank(value), required),
    );

export const permitSchema = z.object({
  permitNumber: line("Enter the permit number.", 60),
  issuingAuthorityId: z.uuid("Choose the issuing authority."),
  address: line("Enter the property address.", 200),
  city: line("Enter the city.", 80),
  countyId: z.uuid("Choose a county."),
  projectType: z.enum(PROJECT_TYPE_KEYS, "Choose a project type."),
  issueDate: z
    .string()
    .refine(isDay, "Enter the issue date.")
    .refine((day) => day >= EARLIEST_ISSUE_DATE, "The issue date can't be before 2000.")
    .refine((day) => day <= dayOf(new Date()), "The issue date can't be in the future."),
  applicant: z
    .string()
    .trim()
    .max(200, "Use 200 characters or fewer.")
    .refine(emptyOrVisible, INVISIBLE_MESSAGE),
  description: z
    .string()
    .trim()
    .max(4000, "Use 4000 characters or fewer.")
    .refine((value) => !isBlank(value), "Enter the permit's description."),
  sourceUrl: z
    .string()
    .trim()
    .max(2000, "That link is too long.")
    .pipe(
      z.url({
        protocol: /^https?$/,
        hostname: z.regexes.domain,
        error: "Enter a web address that starts with https://",
      }),
    ),
});

export type PermitInput = z.input<typeof permitSchema>;
export type Permit = z.output<typeof permitSchema>;

export interface PermitFilters {
  q: string;
  county: string;
  status: PermitStatus | "";
  page: number;
}

type Params = Record<string, string | string[] | undefined>;

/** Reads filters from the address bar, ignoring anything that isn't valid. */
export function parsePermitFilters(params: Params): PermitFilters {
  const one = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const status = one("status");
  const county = one("county");
  const page = Number(one("page"));
  return {
    q: one("q").slice(0, 100),
    county: z.uuid().safeParse(county).success ? county : "",
    status: Object.hasOwn(PERMIT_STATUSES, status) ? (status as PermitStatus) : "",
    page: Number.isInteger(page) && page > 1 && page <= 100_000 ? page : 1,
  };
}

/** A contains-match in which the user's text is never read as a wildcard. */
export function containsPattern(text: string): string {
  return `%${text.toLowerCase().replace(/[\\%_]/g, "\\$&").replaceAll("*", "_")}%`;
}
