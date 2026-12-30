/**
 * What a business's own website says about itself: whether it states the
 * permit's address, and the phone and email it publishes. Read only when
 * RESEARCH_WEBSITES=1, at most three pages a site, only what robots.txt allows.
 * A statement on a website is evidence, never verification.
 */
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { SHARED_HOSTS } from "@/lib/identity/duplicates";
import { compareAddresses, parseAddress, suiteInText } from "./address";
import type { Listing, ResearchPermit } from "./grade";

export const AGENT = "research-client";
const MAX_BYTES = 1_000_000;

const PRIVATE =
  /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|22[4-9]\.|2[3-5]\d\.)|^(::|f[cd]|fe[89ab]|ff)/i;

/** Addresses on this machine or a private network are never fetched. */
export const isPrivateAddress = (ip: string) => PRIVATE.test(ip.replace(/^::ffff:/i, ""));

/** A web address on a public host, or null. */
export function publicUrl(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return null;
  if (isIP(host.replace(/^\[|\]$/g, "")) || !host.includes(".")) return null;
  if (/\.(local|localhost|internal|home|lan)$/.test(host)) return null;
  return url;
}

export type Send = (url: URL) => Promise<Response>;

const send: Send = async (url) => {
  const found = await lookup(url.hostname, { all: true });
  if (found.some((entry) => isPrivateAddress(entry.address))) throw new Error("Not a public address");
  return fetch(url, {
    redirect: "manual",
    headers: { "User-Agent": AGENT, Accept: "text/html,text/plain" },
    signal: AbortSignal.timeout(10_000),
  });
};

/** The body as text, following up to three redirects, each checked again. */
async function read(start: URL, get: Send): Promise<{ url: URL; body: string; status: number }> {
  let url = start;
  for (let hop = 0; hop < 4; hop += 1) {
    const response = await get(url);
    const next = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && next) {
      const target = publicUrl(new URL(next, url).href);
      if (!target) throw new Error("Redirected somewhere that is not public");
      url = target;
      continue;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of (response.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BYTES) break;
      chunks.push(chunk);
    }
    return { url, body: Buffer.concat(chunks).toString("utf8"), status: response.status };
  }
  throw new Error("Too many redirects");
}

/** Whether robots.txt lets us read this path: the longest matching rule wins. */
export function robotsAllows(robots: string, path: string): boolean {
  const groups: { agents: string[]; rules: [boolean, string][] }[] = [];
  let open = false;
  for (const raw of robots.split(/\r?\n/)) {
    const [, field, value] = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(raw) ?? [];
    if (!field) continue;
    if (field.toLowerCase() === "user-agent") {
      if (!open) groups.push({ agents: [], rules: [] });
      groups.at(-1)!.agents.push(value.trim().toLowerCase());
      open = true;
    } else {
      open = false;
      if (value.trim()) groups.at(-1)?.rules.push([field.toLowerCase() === "allow", value.trim()]);
    }
  }
  const mine = groups.filter((g) => g.agents.includes(AGENT));
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  const matches = ([, pattern]: [boolean, string]) =>
    new RegExp(`^${pattern.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}`).test(path);
  const best = rules.filter(matches).toSorted((a, b) => b[1].length - a[1].length || Number(b[0]) - Number(a[0]))[0];
  return best ? best[0] : true;
}

const decode = (text: string) =>
  text.replace(/&amp;/g, "&").replace(/&#64;/g, "@").replace(/&#46;/g, ".").replace(/&nbsp;|&#160;/g, " ");

const textOf = (html: string) =>
  decode(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");

/** Only what the site marks as a phone or email link: digits in prose are too often something else. */
export function contactsIn(html: string): { phones: string[]; emails: string[] } {
  const links = [...decode(html).matchAll(/href\s*=\s*["'](tel|mailto):([^"'?]+)/gi)];
  const of = (kind: string) =>
    links.filter((l) => l[1].toLowerCase() === kind).map((l) => decodeURIComponent(l[2].replace(/%(?![0-9a-f]{2})/gi, "%25")).trim());
  const phones = of("tel")
    .map((value) => value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""))
    .filter((digits) => digits.length === 10)
    .map((d) => `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`);
  const emails = of("mailto").filter((v) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)).map((v) => v.toLowerCase());
  return { phones: [...new Set(phones)], emails: [...new Set(emails)] };
}

/** "suite" when the page gives the street address with this unit, "building" without it, else null. */
export function statesAddress(html: string, street: string, city: string): "suite" | "building" | null {
  const wanted = parseAddress(street, city);
  if (!wanted) return null;
  const text = textOf(html);
  let found: "building" | null = null;
  for (const hit of text.matchAll(new RegExp(`\\b${wanted.number}\\s+[A-Za-z]`, "g"))) {
    const stated = text.slice(hit.index, hit.index + 90).replace(/\b(\d{5})(-\d{4})?.*$/, "");
    // The same number and street in another town is another place.
    if (!new RegExp(`\\b${city}\\b`, "i").test(stated)) continue;
    // Another suite named right there is another tenant's address.
    const unit = /(?:\b(?:suite|ste\.?|unit)\b|#)\s*:?\s*([\w-]+)/i.exec(stated)?.[1];
    if (wanted.unit && unit && unit.toLowerCase() !== wanted.unit.toLowerCase()) continue;
    // The unit can sit between the street and the city, so both readings are tried.
    for (const candidate of [stated, stated.split(new RegExp(`,?\\s+${city}\\b`, "i"))[0]]) {
      const at = parseAddress(candidate, city);
      const match = at && compareAddresses(wanted, at);
      if (match === "suite" && (!wanted.unit || at!.unit)) return "suite";
      if (match) found = "building";
    }
  }
  return found;
}

export interface Target {
  name: string;
  website: string;
  street: string;
  city: string;
  zip: string;
  served: Listing["served"];
}

/**
 * Businesses with a website of their own that a listing places at a permit's
 * suite or building, never at another suite. Those at the suite come first.
 */
export function targetsFrom(listings: Listing[], permits: ResearchPermit[], limit: number): Target[] {
  const wanted = permits.flatMap((p) => {
    const at = parseAddress(p.address, p.city, p.zip);
    return at ? [{ ...at, unit: at.unit || suiteInText(p.description) }] : [];
  });
  const level = (l: Listing) => {
    const at = parseAddress(l.street, l.city, l.zip);
    const found = at ? wanted.map((w) => compareAddresses(w, at)) : [];
    return found.includes("suite") ? 0 : found.includes("building") ? 1 : 2;
  };
  const seen = new Map<string, Target>();
  for (const l of listings.toSorted((a, b) => level(a) - level(b) || a.website.localeCompare(b.website))) {
    if (level(l) === 2) continue;
    const url = publicUrl(l.website);
    if (!url || l.provider === "website" || SHARED_HOSTS.has(url.hostname.replace(/^www\./, ""))) continue;
    const key = `${url.hostname}|${l.street.toLowerCase()}`;
    if (!seen.has(key)) seen.set(key, { name: l.name, website: url.href, street: l.street, city: l.city, zip: l.zip, served: l.served });
  }
  return [...seen.values()].slice(0, limit);
}

/** A listing when the site states the address; null when it does not or may not be read. */
export async function checkSite(target: Target, retrievedOn: string, get: Send = send): Promise<Listing | null> {
  const start = publicUrl(target.website);
  if (!start) return null;
  const robots = await read(new URL("/robots.txt", start), get).catch(() => null);
  // Unreadable because of a server error is treated as closed; missing is open.
  if (!robots || robots.status >= 500) return null;
  const rules = robots.status === 200 ? robots.body : "";
  const allowed = (url: URL) => robotsAllows(rules, url.pathname + url.search);
  if (!allowed(start)) return null;

  const home = await read(start, get);
  if (home.status !== 200) return null;
  const pages = [home];
  const links = [...home.body.matchAll(/href\s*=\s*["']([^"'#]*(?:contact|location|about)[^"'#]*)["']/gi)]
    .flatMap((match) => {
      try {
        const url = publicUrl(new URL(decode(match[1]), home.url).href);
        return url && url.hostname === home.url.hostname && allowed(url) ? [url.href] : [];
      } catch {
        return [];
      }
    });
  for (const link of [...new Set(links)].filter((l) => l !== home.url.href).slice(0, 2)) {
    const page = await read(new URL(link), get).catch(() => null);
    if (page?.status === 200) pages.push(page);
  }

  const states = pages.map((page) => statesAddress(page.body, target.street, target.city));
  const level = states.includes("suite") ? "suite" : states.includes("building") ? "building" : null;
  if (!level) return null;
  const all = pages.map((page) => contactsIn(page.body));
  const host = home.url.hostname.replace(/^www\./, "");
  return {
    provider: "website",
    origin: host,
    license: "Published on the business’s own website",
    recordId: createHash("sha256").update(`${host}|${target.street}`.toLowerCase()).digest("hex").slice(0, 32),
    release: retrievedOn,
    retrievedOn,
    name: target.name,
    // Only what the site states: no suite unless it gave it.
    street: level === "suite" ? target.street : target.street.replace(/\s*,?\s*(\b(suite|ste\.?|unit)\b|#)\s*:?\s*[\w-]+\s*$/i, ""),
    city: target.city,
    zip: target.zip,
    category: "",
    served: target.served,
    phone: all.flatMap((c) => c.phones)[0] ?? "",
    website: home.url.href.slice(0, 2000),
    email: all.flatMap((c) => c.emails)[0] ?? "",
    updatedOn: null,
  };
}
