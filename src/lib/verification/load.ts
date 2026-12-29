import type { SupabaseClient } from "@supabase/supabase-js";
import { loadReview } from "@/lib/review/load";
import type { Database } from "@/types/database";
import { latestOf, statusOf, type Measured } from "./status";

type Tables = Database["public"]["Tables"];
export type VerificationRecord = Tables["verification_records"]["Row"];
export type ValueAssessment = Tables["value_assessments"]["Row"];

const BATCH = 500;

/** Past the API's row cap. */
async function every<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const all: T[] = [];
  for (let from = 0; ; from += BATCH) {
    const { data, error } = await page(from, from + BATCH - 1);
    if (error || !data) throw new Error("Could not load verification", { cause: error });
    all.push(...data);
    if (data.length < BATCH) return all;
  }
}

/** Keeps a list of ids short enough for one request. */
const chunks = <T>(items: T[]) =>
  Array.from({ length: Math.ceil(items.length / 100) }, (_, i) => items.slice(i * 100, i * 100 + 100));

export interface VerificationCase extends Measured {
  permitId: string;
  permitNumber: string;
  projectType: string;
  issueDate: string;
  description: string;
  sourceUrl: string;
  records: VerificationRecord[];
  assessments: ValueAssessment[];
  /** Names from the lead, identity research and verification, newest use first. */
  names: string[];
  /** Verified only if a person's answer verified it on the lead. */
  contacts: { type: string; value: string; from: string; verified: boolean }[];
  links: { url: string; label: string }[];
  evidence: { kind: string; statement: string; namesAddress: boolean; namesUnit: boolean; url: string }[];
}

/**
 * The permits queued for verification, or one of them, with what the other
 * research screens already hold about each.
 */
export async function loadVerification(
  supabase: SupabaseClient<Database>,
  permitId?: string,
): Promise<VerificationCase[]> {
  const records = await every((from, to) => {
    const query = supabase.from("verification_records").select("*").order("seq").range(from, to);
    return permitId ? query.eq("permit_id", permitId) : query;
  });
  const ids = [...new Set(records.map((r) => r.permit_id))];
  if (!ids.length) return [];

  const review = await loadReview(supabase);
  const loaded = await Promise.all(
    chunks(ids).map(async (batch) => {
      const [permits, candidates, links, assessments] = await Promise.all([
        supabase
          .from("permits")
          .select("id, permit_number, address, city, project_type, issue_date, description, source_url")
          .in("id", batch)
          .is("removed_at", null),
        supabase
          .from("business_candidates")
          .select(
            "permit_id, status, role, business:businesses!business_candidates_business_id_fkey(id, name, legal_name, other_names, website), evidence:candidate_evidence(kind, statement, source_url, names_address, names_unit)",
          )
          .in("permit_id", batch),
        supabase.from("lead_permits").select("permit_id, lead_id").in("permit_id", batch),
        supabase.from("value_assessments").select("*").in("permit_id", batch).order("seq"),
      ]);
      const failed = permits.error ?? candidates.error ?? links.error ?? assessments.error;
      if (failed) throw new Error("Could not load verification", { cause: failed });
      return { permits: permits.data!, candidates: candidates.data!, links: links.data!, assessments: assessments.data! };
    }),
  );
  const permits = loaded.flatMap((l) => l.permits);
  const candidates = loaded.flatMap((l) => l.candidates);
  const leadOf = new Map(loaded.flatMap((l) => l.links).map((l) => [l.permit_id, l.lead_id]));
  const assessments = loaded.flatMap((l) => l.assessments);

  const businessIds = [...new Set(candidates.flatMap((c) => (c.status === "rejected" || !c.business ? [] : [c.business.id])))];
  const known = (
    await Promise.all(
      chunks(businessIds).map(async (batch) => {
        const { data, error } = await supabase
          .from("business_contacts")
          .select("business_id, permit_id, kind, value, flag")
          .in("business_id", batch)
          .in("kind", ["phone", "email"])
          .is("erased_at", null);
        if (error) throw new Error("Could not load contacts", { cause: error });
        return data;
      }),
    )
  ).flat();

  const cases = permits.map((permit) => {
    const address = `${permit.address}, ${permit.city}`;
    const own = records.filter((r) => r.permit_id === permit.id);
    const mine = candidates.filter((c) => c.permit_id === permit.id && c.status !== "rejected" && c.business);
    const lead = review.find((l) => l.leadId === leadOf.get(permit.id));
    const latest = latestOf(own, address);
    const judged = assessments.filter((a) => a.permit_id === permit.id);

    const names = [
      lead?.facts.businessName,
      ...mine
        .toSorted((a, b) => Number(b.status === "confirmed") - Number(a.status === "confirmed"))
        .flatMap((c) => [c.business!.name, c.business!.legal_name, ...c.business!.other_names]),
      ...own.map((r) => r.name_seen).toReversed(),
    ].filter((name): name is string => Boolean(name?.trim()));

    const contacts = [
      ...(lead?.facts.contacts ?? []).map((c) => ({
        type: c.type,
        value: c.value,
        from: "Lead",
        verified: c.state === "verified",
      })),
      ...known
        .filter(
          (k) =>
            (k.flag === "none" || k.flag === "needs_review") &&
            (!k.permit_id || k.permit_id === permit.id) &&
            mine.some((c) => c.business!.id === k.business_id),
        )
        .map((k) => ({ type: k.kind, value: k.value, from: "Contact research", verified: false })),
    ].filter((c, i, all) => c.value.trim() && all.findIndex((o) => o.value === c.value) === i);

    const evidence = mine.flatMap((c) =>
      c.evidence.map((e) => ({
        kind: e.kind,
        statement: e.statement,
        namesAddress: e.names_address,
        namesUnit: e.names_unit,
        url: e.source_url,
      })),
    );
    const links = [
      { url: permit.source_url, label: "Permit record" },
      ...mine.map((c) => ({ url: c.business!.website, label: "Website" })),
      ...evidence.map((e) => ({ url: e.url, label: "Research source" })),
      ...own.map((r) => ({ url: r.source_url, label: r.method === "public_source" ? "Web source" : "Verification source" })),
    ].filter((l, i, all) => l.url && all.findIndex((o) => o.url === l.url) === i);

    return {
      permitId: permit.id,
      permitNumber: permit.permit_number,
      address,
      projectType: permit.project_type,
      issueDate: permit.issue_date,
      description: permit.description,
      sourceUrl: permit.source_url,
      records: own,
      assessments: judged,
      latest,
      status: statusOf(own, address),
      names: [...new Set(names)],
      businessName: names[0] ?? "",
      contacts,
      hasContact: contacts.length > 0 || ["confirmed", "supported"].includes(latest.contact?.outcome ?? ""),
      links,
      evidence,
      tags: judged.at(-1)?.tags ?? [],
      qualified: Boolean(lead?.qualifiedAt),
      assignable: Boolean(lead?.qualifiedAt && lead.spots < 3 && lead.companies.some((c) => !c.problem)),
    };
  });
  // Those with something recorded first, then by permit number.
  return cases.toSorted(
    (a, b) =>
      Number(a.status === "not_started") - Number(b.status === "not_started") ||
      Number(!a.businessName) - Number(!b.businessName) ||
      a.permitNumber.localeCompare(b.permitNumber),
  );
}
