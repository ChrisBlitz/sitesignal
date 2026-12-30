/**
 * Researches every candidate permit against the listings held. Deterministic:
 * the client is passed in, so the admin screen and the script run the same code.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { opportunityFor } from "@/lib/permits/opportunity";
import type { Database, Json } from "@/types/database";
import { buildingKey, compareAddresses, parseAddress } from "./address";
import { gradePermit, PROVIDERS, RULES_VERSION, type Listing, type Provider, type ResearchPermit, type Result } from "./grade";

const PAGE = 500;
const CHUNK = 1000;
type Client = SupabaseClient<Database>;

async function every<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error || !data) throw new Error("Could not read for research", { cause: error });
    all.push(...data);
    if (data.length < PAGE) return all;
  }
}

export interface PermitForResearch extends ResearchPermit {
  id: string;
  excluded: boolean;
  confirmed: boolean;
}

export async function loadPermits(supabase: Client): Promise<PermitForResearch[]> {
  const rows = await every((from, to) =>
    supabase
      .from("permits")
      .select(
        "id, address, city, applicant, description, project_type, records:county_permit_records(seq, needs_review, reviewed_at, record), identities:business_candidates(status)",
      )
      .is("removed_at", null)
      .order("id")
      .range(from, to),
  );
  return rows.map((row) => {
    const newest = row.records.toSorted((a, b) => b.seq - a.seq)[0];
    const county = (newest?.record ?? {}) as Record<string, string>;
    return {
      id: row.id,
      address: row.address,
      city: row.city,
      // The county writes "STREET\nCITY, VA 20147"; a permit typed by hand has no ZIP code.
      zip: /\bVA\s+(\d{5})/i.exec(county.Address ?? "")?.[1] ?? "",
      applicant: row.applicant,
      description: row.description,
      excluded: opportunityFor(row, row.records).class === "excluded",
      confirmed: row.identities.some((i) => i.status === "confirmed"),
    };
  });
}

/** The listings of each source's latest load, with when and from which release they were read. */
export async function loadListings(supabase: Client): Promise<Listing[]> {
  const snapshots = await supabase.from("source_snapshots").select("id, release, loaded_at");
  if (snapshots.error) throw new Error("Could not read the sources", { cause: snapshots.error });
  const byId = new Map(snapshots.data.map((s) => [s.id, s]));
  const rows = await every((from, to) => supabase.from("source_listings").select("*").order("id").range(from, to));
  return rows.map((row) => ({
    provider: row.provider as Provider,
    origin: row.origin,
    license: row.license,
    recordId: row.record_id,
    release: byId.get(row.snapshot_id)?.release ?? "",
    retrievedOn: byId.get(row.snapshot_id)?.loaded_at.slice(0, 10) ?? "",
    name: row.name,
    street: row.street,
    city: row.city,
    zip: row.zip,
    category: row.category,
    served: row.served as Listing["served"],
    phone: row.phone,
    website: row.website,
    email: row.email,
    updatedOn: row.updated_on,
  }));
}

/** Listings in the same building as any permit: nothing else is worth keeping. */
export function nearPermits(listings: Listing[], permits: ResearchPermit[]): Listing[] {
  const wanted = Map.groupBy(
    permits.flatMap((p) => parseAddress(p.address, p.city, p.zip) ?? []),
    buildingKey,
  );
  return listings.filter((listing) => {
    const at = parseAddress(listing.street, listing.city, listing.zip);
    return at && wanted.get(buildingKey(at))?.some((permit) => compareAddresses(permit, at));
  });
}

/** Proposed only when the evidence points at one business that could be a customer's prospect. */
export function proposalFor(result: Result, permit: ResearchPermit) {
  const served = result.served === "medical" || result.served === "office";
  if (!(result.grade === "A" && result.served !== "not_served") && !(result.grade === "B" && served)) return null;
  const chosen = result.matches.find((m) => m.name === result.businessName);
  if (!chosen) return null;
  return {
    name: chosen.name,
    website: chosen.websites[0] ?? "",
    evidence: chosen.sources.slice(0, 3).map((source) => ({
      kind: source.provider === "nppes" ? "public_registry" : source.provider === "website" ? "business_website" : "other_public_source",
      sourceUrl: source.url,
      // No phone or email here: evidence is permanent, and a contact must stay erasable.
      statement:
        `${PROVIDERS[source.provider]}, release ${source.release}, record ${source.recordId} ` +
        `(from ${source.origin}, ${source.license}, listing updated ${source.updatedOn ?? "not stated"}) lists ` +
        `“${source.listedName}” at ${source.listedAddress}.` +
        (result.grade === "B" ? ` The permit at ${permit.address} does not settle it: it may be the previous tenant.` : ""),
      namesUnit: source.facts.includes("suite") && chosen.unitMatch === "suite",
      observedOn: source.retrievedOn,
    })),
  };
}

/** What a finding was worked out from. A new release holding the same facts is not a change. */
const inputHash = (permit: ResearchPermit, result: Result) =>
  createHash("sha256")
    .update(
      JSON.stringify([RULES_VERSION, permit.address, permit.city, permit.zip, permit.applicant, permit.description, result], (key, value) =>
        key === "release" || key === "retrievedOn" ? undefined : value,
      ),
    )
    .digest("hex");

export type Finding = { permitId: string; inputHash: string } & Partial<Result> & {
    proposal?: NonNullable<ReturnType<typeof proposalFor>>;
    failed?: boolean;
    failure?: string;
  };

export function researchPermit(permit: PermitForResearch, listings: Listing[], today: string): Finding {
  try {
    const result = gradePermit(permit, listings, today);
    const proposal = proposalFor(result, permit);
    return { permitId: permit.id, inputHash: inputHash(permit, result), ...result, ...(proposal ? { proposal } : {}) };
  } catch (error) {
    return { permitId: permit.id, inputHash: "", failed: true, failure: String(error).slice(0, 500) };
  }
}

export interface RunCounts {
  permits: number;
  written: number;
  unchanged: number;
  proposed: number;
  failed: number;
}

export async function runResearch(
  supabase: Client,
  { today, errors = [], counts = {} }: { today: string; errors?: string[]; counts?: Record<string, number> },
): Promise<RunCounts> {
  const [permits, listings] = await Promise.all([loadPermits(supabase), loadListings(supabase)]);
  if (!listings.length) throw new Error("No listings are loaded. Run `pnpm research:run` first.");
  const byBuilding = Map.groupBy(listings, (l) => {
    const at = parseAddress(l.street, l.city, l.zip);
    return at ? buildingKey(at) : "";
  });
  const findings = permits
    .filter((p) => !p.excluded && !p.confirmed)
    .map((permit) => {
      const at = parseAddress(permit.address, permit.city, permit.zip);
      return researchPermit(permit, (at && byBuilding.get(buildingKey(at))) || [], today);
    });

  const total: RunCounts = { permits: findings.length, written: 0, unchanged: 0, proposed: 0, failed: 0 };
  for (let from = 0; from === 0 || from < findings.length; from += CHUNK) {
    const { data, error } = await supabase.rpc("save_research_findings", {
      p_rules: RULES_VERSION,
      p_findings: findings.slice(from, from + CHUNK) as unknown as Json,
      p_counts: { permits: findings.length, listings: listings.length, ...counts },
      p_errors: errors,
    });
    if (error) throw new Error("Could not save the research", { cause: error });
    const saved = data as unknown as RunCounts;
    for (const key of ["written", "unchanged", "proposed", "failed"] as const) total[key] += saved[key];
  }
  return total;
}
