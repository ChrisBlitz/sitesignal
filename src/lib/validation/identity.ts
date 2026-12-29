import { z } from "zod";
import { EVIDENCE_KINDS, NEEDS_LINK, ROLES, type EvidenceKind, type Role } from "@/lib/identity/support";
import { isBlank } from "./text";

const url = z
  .string()
  .trim()
  .max(2000, "Use 2000 characters or fewer.")
  .refine((value) => value === "" || /^https?:\/\/\S+$/i.test(value), "Enter a link that starts with https://.")
  .default("");
const name = z.string().trim().max(200, "Use 200 characters or fewer.").default("");
const checkbox = z.string().optional().transform((value) => value === "on");
const role = z.enum(Object.keys(ROLES) as [Role, ...Role[]]);

export const candidateSchema = z
  .object({ businessId: z.union([z.uuid(), z.literal("")]).default(""), name, website: url, role })
  .refine((v) => v.businessId || !isBlank(v.name), {
    path: ["name"],
    message: "Enter the business name, or choose one already recorded.",
  });

export const evidenceSchema = z
  .object({
    kind: z.enum(Object.keys(EVIDENCE_KINDS) as [EvidenceKind, ...EvidenceKind[]]),
    sourceUrl: url,
    statement: z
      .string()
      .trim()
      .max(1000, "Use 1000 characters or fewer.")
      .refine((value) => !isBlank(value), "Say what the source shows."),
    namesAddress: checkbox,
    namesUnit: checkbox,
    observedOn: z.iso.date("Enter the date you saw it."),
  })
  .refine((v) => !NEEDS_LINK.includes(v.kind) || v.sourceUrl, { path: ["sourceUrl"], message: "Add the link." })
  .refine((v) => v.namesAddress || !v.namesUnit, {
    path: ["namesAddress"],
    message: "A source that names the unit names the address too.",
  });

export const decisionSchema = z
  .object({
    status: z.enum(["proposed", "needs_research", "confirmed", "rejected"]),
    role,
    note: z.string().trim().max(500, "Use 500 characters or fewer.").default(""),
  })
  .refine((v) => v.status !== "rejected" || !isBlank(v.note), { path: ["note"], message: "Say why." });

export const describeSchema = z.object({
  legalName: name,
  otherNames: z
    .string()
    .default("")
    .transform((value) => value.split("\n").map((line) => line.trim()).filter(Boolean))
    .pipe(z.array(z.string().max(200)).max(10, "Ten trade names at most.")),
  website: url,
});
