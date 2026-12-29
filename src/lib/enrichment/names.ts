/** Whether a permit's own words name a listed business. Deliberately strict. */
import { nameKey } from "@/lib/identity/duplicates";

/** Words too common to identify a business on their own. */
const GENERIC = new Set(
  ("the a an and of at for in to by new llc inc pllc pc co company corp group services service center centre " +
    "office offices medical dental health care clinic studio shop store salon suite unit building county public " +
    "school schools virginia va loudoun ashburn leesburg sterling dulles purcellville middleburg chantilly aldie " +
    "brambleton stone ridge south riding lansdowne one two family associates solutions management properties " +
    "construction design architecture renovation interior tenant space business").split(" "),
);

const words = (text: string) =>
  text.toLowerCase().replace(/['’.]/g, "").replaceAll("&", " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export const distinctive = (name: string) =>
  nameKey(name).split(" ").filter((word) => word.length > 2 && !GENERIC.has(word) && !/^\d+$/.test(word));

export function namedInText(name: string, text: string): boolean {
  const key = nameKey(name);
  const marks = distinctive(name);
  if (!marks.length) return false;
  const padded = ` ${words(text)} `;
  if (padded.includes(` ${key} `)) return true;
  // Every distinctive word, and at least two, when the wording differs.
  return marks.length >= 2 && marks.every((word) => padded.includes(` ${word} `));
}

export const sharesName = (first: string, second: string) =>
  distinctive(first).some((word) => distinctive(second).includes(word));
