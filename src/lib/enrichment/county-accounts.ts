/**
 * Loudoun County's published business accounts (Commissioner of the Revenue):
 * "Active Business Accounts" and the quarterly "New Business Accounts", both
 * PDFs. An account at a suite is official, recent evidence that a business
 * operates there. It has no phone or business type, and it is not a
 * confirmation by a person. Many accounts are home-based individuals: only
 * accounts in a permit's building are ever stored (see nearPermits).
 */
import { createHash } from "node:crypto";
import type { Served } from "./category";
import type { Listing } from "./grade";

export const COUNTY_LISTS = {
  active: { url: "https://www.loudoun.gov/DocumentCenter/View/169594/", title: "ACTIVE BUSINESS ACCOUNTS" },
  new: { url: "https://www.loudoun.gov/DocumentCenter/View/169595/", title: "NEW BUSINESS ACCOUNTS" },
} as const;

export interface Account {
  legalName: string;
  tradeName: string;
  address: string;
  city: string;
  zip: string;
}

/**
 * Reads one page's text, a cell to a line in reading order: one or two names,
 * street, city, state, ZIP. The county's headings and footer are skipped.
 */
export function accountsFromLines(lines: string[]): Account[] {
  const start = lines.findIndex((line) => line.trim() === "ZIP");
  if (start < 0) return [];
  const found: Account[] = [];
  let cells: string[] = [];
  for (const raw of lines.slice(start + 1)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line || /^(prepared by|as of\b)|^[A-Z][a-z]+ \d{2}, \d{4}$/i.test(line)) continue;
    cells.push(line);
    if (!/^\d{5}(-\d{4})?$/.test(line) || cells.length < 5 || !/^[A-Z]{2}$/.test(cells.at(-2)!)) continue;
    const names = cells.slice(0, -4);
    const [address, city, state] = cells.slice(-4);
    if (state === "VA") {
      found.push({
        legalName: names[0],
        tradeName: names.length > 1 ? names.at(-1)! : "",
        address,
        city,
        zip: line.slice(0, 5),
      });
    }
    cells = [];
  }
  return found;
}

/** The day the list says it covers up to, as YYYY-MM-DD, or null. */
export function asOfDay(text: string): string | null {
  const match = /(?:As of|TO)\s+([A-Z][a-z]{2,8}) (\d{2}), (\d{4})/.exec(text.replace(/\s+/g, " "));
  if (!match) return null;
  const month = "JanFebMarAprMayJunJulAugSepOctNovDec".indexOf(match[1].slice(0, 3)) / 3 + 1;
  return Number.isInteger(month) ? `${match[3]}-${String(month).padStart(2, "0")}-${match[2]}` : null;
}

const MEDICAL = /\b(dental|dentist\w*|orthodont\w*|endodont\w*|periodont\w*|medical|medicine|pediatric\w*|physicians?|health ?care|clinic|chiropract\w*|optometr\w*|eye ?care|dermatolog\w*|behavioral health|psych\w*|counsell?ing|therap\w*|acupunctur\w*|family practice|urgent care|cardiology|oral surgery)\b/i;
const OFFICE = /\b(law (firm|office|group)|attorneys?|cpas?|accounting|accountants|insurance|realty|mortgage|title (company|services)|wealth management|financial (group|services|advisors)|engineering|architects?)\b/i;
/** Named for something that is plainly neither, or a company that only holds property. */
const OTHER = /\b(restaurant|cafe|pizza|grill|bakery|deli|salon|spa|barber|nails?|fitness|gym|daycare|preschool|school|church|auto|cleaning|construction|landscaping|plumbing|hvac|trucking|transport|logistics|holdings?|properties|real estate investments|association)\b/i;

export function servedByName(name: string): Served {
  if (MEDICAL.test(name)) return /\b(spa|salon|supply|management|billing|consulting)\b/i.test(name) ? "unknown" : "medical";
  if (OFFICE.test(name)) return "office";
  return OTHER.test(name) ? "not_served" : "unknown";
}

const key = (account: Account) =>
  createHash("sha256")
    .update(`${account.legalName}|${account.tradeName}|${account.address}|${account.zip}`.toLowerCase())
    .digest("hex")
    .slice(0, 32);

/** Listings for the accounts, marking those the newest quarterly list also has. */
export function accountListings(
  active: Account[],
  added: Account[],
  read: { release: string; retrievedOn: string },
): Listing[] {
  const isNew = new Set(added.map(key));
  const all = new Map([...added, ...active].map((account) => [key(account), account]));
  return [...all].flatMap(([id, account]) => {
    const traded = account.tradeName && account.tradeName !== "N/A" ? account.tradeName : "";
    const listing: Listing = {
    provider: "loudoun" as const,
    origin: "loudoun_business_accounts",
    license: "Loudoun County published list",
    recordId: id,
    release: read.release,
    retrievedOn: read.retrievedOn,
    name: (traded || account.legalName).slice(0, 200),
    street: account.address.slice(0, 300),
    city: account.city.slice(0, 100),
    zip: account.zip,
    category: isNew.has(id) ? NEW_ACCOUNT : "",
    served: servedByName(`${account.legalName} ${account.tradeName}`),
    phone: "",
    website: "",
    email: "",
    updatedOn: read.release,
    };
    // Directories may use either name, so both are matched. They are one account.
    return traded && traded.toLowerCase() !== account.legalName.toLowerCase()
      ? [listing, { ...listing, recordId: `${id}-legal`, name: account.legalName.slice(0, 200) }]
      : [listing];
  });
}

export const NEW_ACCOUNT = "New business account";
