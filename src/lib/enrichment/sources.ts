/**
 * Turns the two public datasets into listings. Only organisations' published
 * business details are read: no person's name, title or licence is kept.
 */
import { z } from "zod";
import { servedByNppes, servedByOverture } from "./category";
import type { Listing } from "./grade";

const text = z.string().nullish().transform((v) => (v ?? "").replace(/\s+/g, " ").trim());
const list = z.array(z.string()).nullish().transform((v) => v ?? []);

const overtureSchema = z.object({
  id: z.string(),
  operating_status: text,
  names: z.object({ primary: text }),
  addresses: z.array(z.object({ freeform: text, locality: text, postcode: text, region: text })).nullish(),
  phones: list,
  websites: list,
  emails: list,
  taxonomy: z.object({ hierarchy: list }).nullish(),
  sources: z.array(z.object({ property: text, dataset: text, license: text, update_time: text })),
});

const phone = (value: string) => {
  const digits = value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return digits.length === 10 ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}` : "";
};
const website = (value: string) => (/^https?:\/\/\S+$/i.test(value) && value.length <= 500 ? value : "");
const email = (value: string) => (value.length <= 254 && z.email().safeParse(value).success ? value : "");
const date = (value: string) => (/^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);

interface Read {
  release: string;
  retrievedOn: string;
}

/** One Overture place, a JSON line. Null when it isn't a usable Virginia business. */
export function overtureListing(line: unknown, { release, retrievedOn }: Read): Listing | null {
  const parsed = overtureSchema.safeParse(line);
  if (!parsed.success) return null;
  const p = parsed.data;
  const at = p.addresses?.[0];
  const source = p.sources.find((s) => !s.property) ?? p.sources[0];
  if (!at?.freeform || !p.names.primary || !source?.dataset || p.operating_status === "permanently_closed") return null;
  if (at.region && !/VA$/i.test(at.region)) return null;
  const category = p.taxonomy?.hierarchy.join("/") ?? "";
  return {
    provider: "overture",
    origin: source.dataset,
    license: source.license,
    recordId: p.id,
    release,
    retrievedOn,
    name: p.names.primary.slice(0, 200),
    street: at.freeform.slice(0, 300),
    city: at.locality.slice(0, 100),
    zip: /\d{5}/.exec(at.postcode)?.[0] ?? "",
    category: category.slice(0, 200),
    served: servedByOverture(category),
    phone: phone(p.phones[0] ?? ""),
    website: website(p.websites[0] ?? ""),
    email: email(p.emails[0] ?? ""),
    updatedOn: date(source.update_time),
  };
}

const nppesAddress = z.object({
  address_1: text,
  address_2: text,
  address_purpose: text,
  city: text,
  state: text,
  postal_code: text,
  telephone_number: text,
});
const nppesSchema = z.object({
  number: z.coerce.string(),
  basic: z.object({ organization_name: text, last_updated: text, status: text }),
  addresses: z.array(nppesAddress),
  practiceLocations: z.array(nppesAddress).nullish(),
  taxonomies: z.array(z.object({ code: text, desc: text, primary: z.boolean().nullish() })).nullish(),
});

/** An organisation's practice locations. Mailing addresses are ignored. */
export function nppesListings(item: unknown, { release, retrievedOn }: Read): Listing[] {
  const parsed = nppesSchema.safeParse(item);
  if (!parsed.success || parsed.data.basic.status !== "A" || !parsed.data.basic.organization_name) return [];
  const { number, basic, addresses, practiceLocations, taxonomies } = parsed.data;
  const main = taxonomies?.find((t) => t.primary) ?? taxonomies?.[0];
  return [...addresses.filter((a) => a.address_purpose === "LOCATION"), ...(practiceLocations ?? [])]
    .filter((a) => a.state === "VA" && a.address_1)
    .map((a, index) => ({
      provider: "nppes" as const,
      origin: "nppes",
      license: "US federal public data",
      recordId: index ? `${number}-${index + 1}` : number,
      release,
      retrievedOn,
      name: basic.organization_name.slice(0, 200),
      street: `${a.address_1} ${a.address_2}`.trim().slice(0, 300),
      city: a.city.slice(0, 100),
      zip: a.postal_code.slice(0, 5),
      category: main ? `${main.code} ${main.desc}`.slice(0, 200) : "",
      served: servedByNppes(main?.code ?? ""),
      phone: phone(a.telephone_number),
      website: "",
      email: "",
      updatedOn: date(basic.last_updated),
    }));
}
