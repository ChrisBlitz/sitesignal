import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Json } from "../../src/types/database";
import {
  anonClient,
  cleanUp,
  createAdmin,
  loudounAuthority,
  retirePermits,
  serviceClient,
  signUpConfirmed,
} from "../helpers/supabase";

const service = serviceClient();
const RUN = `RES-${Date.now()}`;
const created: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let other: Awaited<ReturnType<typeof createAdmin>>;
let customer: Awaited<ReturnType<typeof signUpConfirmed>>;
let authority: { id: string; county_id: string };

beforeAll(async () => {
  authority = await loudounAuthority();
  admin = await createAdmin();
  other = await createAdmin();
  customer = await signUpConfirmed({ full_name: "Casey", company_name: `${RUN} Cleaning` });
  created.push(admin.userId, other.userId, customer.userId);
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(created);
});

let next = 0;
/** A New permit. Each gets its own street unless one is given. */
async function addPermit(address?: string, extra: object = {}) {
  const n = next++;
  const { data, error } = await admin.client
    .from("permits")
    .insert({
      permit_number: `${RUN}-${n}`,
      issuing_authority_id: authority.id,
      address: address ?? `${n} ${RUN} Way`,
      city: "Testville",
      county_id: authority.county_id,
      project_type: "tenant_improvement",
      issue_date: "2026-01-05",
      description: "Exam rooms and reception.",
      source_url: "https://records.test.example/1",
      ...extra,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

type Values = Record<string, Json>;
const draft = (name: string, over: Values = {}): Values => ({
  businessName: name,
  businessType: "medical_office",
  addressConfirmation: "now",
  askForTitle: "Practice manager",
  reason: "Exam rooms need nightly cleaning.",
  evidenceSource: "permit_record",
  evidenceDetail: "Exam rooms",
  evidenceConfirmation: "now",
  contacts: {
    phone: { value: "703-555-0112", state: "verified", confirmation: "now" },
    email: { value: "", state: "not_researched", confirmation: "now" },
  },
  details: {},
  ...over,
});

/** The same draft sent again, unchanged confirmations and all. */
const kept = (name: string, over: Values = {}) =>
  draft(name, {
    addressConfirmation: "keep",
    evidenceConfirmation: "keep",
    contacts: {
      phone: { value: "703-555-0112", confirmation: "keep" },
      email: { value: "", confirmation: "keep" },
    },
    ...over,
  });

const unique = () => `Business ${RUN} ${next++}`;

async function save(permitId: string, version: string | null, values: Values, client = admin.client) {
  const { data, error } = await client.rpc("save_research", {
    p_permit_id: permitId,
    p_version: version!,
    p_values: values,
  });
  return { result: data as { status: string; leadId?: string } | null, error };
}

async function lead(id: string) {
  const { data, error } = await admin.client
    .from("leads")
    .select("*, contacts:lead_contacts(*), permits:lead_permits!lead_permits_lead_id_fkey(permit_id)")
    .eq("id", id)
    .single();
  if (error) throw error;
  const phone = data.contacts.find((c) => c.type === "phone")!;
  const email = data.contacts.find((c) => c.type === "email")!;
  return { ...data, phone, email };
}

const permit = async (id: string) =>
  (await service.from("permits").select("*").eq("id", id).single()).data!;

async function started(name = unique(), address?: string) {
  const permitId = await addPermit(address);
  const { result, error } = await save(permitId, null, draft(name));
  if (error) throw error;
  const saved = await lead(result!.leadId!);
  return { permitId, name, ...saved, leadId: saved.id };
}

describe("who can use research", () => {
  it("shows customers and visitors nothing and takes nothing from them", async () => {
    const work = await started();
    for (const client of [customer.client, anonClient()]) {
      for (const table of ["leads", "lead_permits", "lead_contacts"] as const) {
        const read = await client.from(table).select("*");
        expect(read.data ?? []).toEqual([]);
      }
      const spare = await addPermit();
      const attempt = await save(spare, null, draft(unique()), client);
      expect(attempt.error?.code).toBe("42501");
      const attached = await client.rpc("attach_permit", {
        p_lead_id: work.leadId,
        p_version: work.updated_at,
        p_permit_id: spare,
      });
      expect(attached.error).not.toBeNull();
      expect((await permit(spare)).research_status).toBe("new");
    }
  });

  it("refuses direct writes, even from an admin", async () => {
    const work = await started();
    const attempts = await Promise.all([
      admin.client.from("leads").update({ business_name: "Changed" }).eq("id", work.leadId),
      admin.client.from("leads").delete().eq("id", work.leadId),
      admin.client.from("lead_contacts").update({ state: "failed" }).eq("lead_id", work.leadId),
      admin.client.from("lead_permits").delete().eq("lead_id", work.leadId),
    ]);
    for (const attempt of attempts) expect(attempt.error?.code).toBe("42501");
  });

  it("stops at once when the admin's session ends", async () => {
    const gone = await createAdmin();
    created.push(gone.userId);
    const spare = await addPermit();
    await gone.client.auth.signOut();
    const stale = anonClient();
    const read = await stale.from("leads").select("id");
    expect(read.data ?? []).toEqual([]);
    const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/save_research`, {
      method: "POST",
      headers: {
        apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
        authorization: `Bearer ${gone.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ p_permit_id: spare, p_version: null, p_values: draft(unique()) }),
    });
    expect(response.ok).toBe(false);
    expect((await permit(spare)).research_status).toBe("new");
  });
});

describe("saving a draft", () => {
  it("creates the lead, records who and when, and locks the permit", async () => {
    const work = await started();
    expect(work.permits).toEqual([{ permit_id: work.permitId }]);
    expect(work.main_permit_id).toBe(work.permitId);
    expect(work.address_confirmed_by).toBe(admin.userId);
    expect(work.evidence_confirmed_at).not.toBeNull();
    expect(work.phone).toMatchObject({ state: "verified", method: "phone_call", checked_by: admin.userId });
    expect(work.email).toMatchObject({ state: "not_researched", method: null, checked_by: null });
    expect((await permit(work.permitId)).research_status).toBe("in_research");

    const edit = await admin.client.from("permits").update({ city: "Ashburn" }).eq("id", work.permitId).select();
    expect(edit.data).toEqual([]);
  });

  it("refuses an out-of-date save", async () => {
    const work = await started();
    const first = await save(work.permitId, work.updated_at, kept(work.name, { askForTitle: "Owner" }), other.client);
    expect(first.result?.status).toBe("saved");
    const second = await save(work.permitId, work.updated_at, kept(work.name, { askForTitle: "Manager" }));
    expect(second.result?.status).toBe("stale");
    const without = await save(work.permitId, null, draft(work.name));
    expect(without.result?.status).toBe("stale");
    expect((await lead(work.leadId)).ask_for_title).toBe("Owner");
  });

  it("makes one lead when two admins save a new permit at once", async () => {
    const permitId = await addPermit();
    const [a, b] = await Promise.all([
      save(permitId, null, draft(unique())),
      save(permitId, null, draft(unique()), other.client),
    ]);
    expect([a.result?.status, b.result?.status].sort()).toEqual(["saved", "stale"]);
    const links = await service.from("lead_permits").select("lead_id").eq("permit_id", permitId);
    expect(links.data).toHaveLength(1);
  });

  it("won't make a second lead for the same business at the same address", async () => {
    const address = `500 ${RUN} Plaza, Suite 1`;
    const work = await started(unique(), address);
    const again = await addPermit(address);
    const repeat = await save(again, null, draft(`  ${work.name.toUpperCase()} `));
    expect(repeat.result).toEqual({ status: "duplicate", leadId: work.leadId });
    expect((await permit(again)).research_status).toBe("new");

    // Another suite is another location, and another business is another lead.
    const suite = await addPermit(`500 ${RUN} Plaza, Suite 2`);
    expect((await save(suite, null, draft(work.name))).result?.status).toBe("saved");
    expect((await save(again, null, draft(unique()))).result?.status).toBe("saved");
  });

  it("verifies only a real, matching kind of contact on a named business", async () => {
    const attempt = async (values: Values) => (await save(await addPermit(), null, values)).error?.code;
    const phone = (value: string) => ({
      contacts: { phone: { value, state: "verified", confirmation: "now" } },
    });
    expect(await attempt(draft(unique(), phone("")))).toBe("23514");
    expect(await attempt(draft(unique(), phone("555-0112")))).toBe("23514");
    expect(await attempt(draft("", { ...phone("703-555-0112"), addressConfirmation: "none" }))).toBe("23514");
    expect(await attempt(draft(unique(), { evidenceDetail: "" }))).toBe("23514");
    const extension = await attempt(draft(unique(), phone("(703) 555-0112 ext. 4")));
    expect(extension).toBeUndefined();
  });

  it("stores optional details with a date only when verified", async () => {
    const permitId = await addPermit();
    const name = unique();
    const { result } = await save(permitId, null, draft(name, {
      details: {
        decisionMaker: { value: "Practice owner", source: "verified" },
        squareFootage: { value: "4800", source: "permit" },
        openingWindow: { value: "March", source: "verified" },
      },
    }));
    const stored = (await lead(result!.leadId!)).details as Record<string, Record<string, string>>;
    expect(stored.decisionMaker.verifiedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(stored.squareFootage).toEqual({ value: "4800", source: "permit" });
    expect(stored.openingWindow).toEqual({ value: "March", source: "estimate" });
  });
});

describe("a change clears what was confirmed against the old fact", () => {
  it("a new business name clears everything carried over", async () => {
    const work = await started();
    await save(work.permitId, work.updated_at, kept(unique(), {
      details: {},
    }));
    const after = await lead(work.leadId);
    expect(after.address_confirmed_at).toBeNull();
    expect(after.evidence_confirmed_at).toBeNull();
    expect(after.phone.state).toBe("not_researched");
  });

  it("keeps what was confirmed again in the same save", async () => {
    const work = await started();
    await save(work.permitId, work.updated_at, draft(unique()));
    const after = await lead(work.leadId);
    expect(after.address_confirmed_at).not.toBeNull();
    expect(after.evidence_confirmed_at).not.toBeNull();
    expect(after.phone.state).toBe("verified");
  });

  it("capitals and spacing change nothing", async () => {
    const work = await started();
    await save(work.permitId, work.updated_at, kept(`  ${work.name.toLowerCase()} `));
    const after = await lead(work.leadId);
    expect(after.address_confirmed_at).toBe(work.address_confirmed_at);
    expect(after.phone.state).toBe("verified");
  });

  it("a new number or reason clears only its own check", async () => {
    const work = await started();
    await save(work.permitId, work.updated_at, kept(work.name, {
      contacts: { phone: { value: "703-555-0199", confirmation: "keep" }, email: { value: "" } },
    }));
    let after = await lead(work.leadId);
    expect(after.phone.state).toBe("not_researched");
    expect(after.address_confirmed_at).not.toBeNull();
    expect(after.evidence_confirmed_at).not.toBeNull();

    await save(work.permitId, after.updated_at, kept(work.name, { reason: "Something else." }));
    after = await lead(work.leadId);
    expect(after.evidence_confirmed_at).toBeNull();
    expect(after.address_confirmed_at).not.toBeNull();
  });

  async function correct(permitId: string, values: Values) {
    const current = await permit(permitId);
    const { data, error } = await admin.client.rpc("correct_permit", {
      p_id: permitId,
      p_version: current.updated_at,
      p_reason: "Test correction",
      p_values: values,
    });
    if (error) throw error;
    expect(data).toBe("corrected");
  }

  it("a corrected address clears the address and contacts, and the draft goes stale", async () => {
    const work = await started();
    await correct(work.permitId, { address: `9 ${RUN} Corrected Rd` });
    const after = await lead(work.leadId);
    expect(after.address_confirmed_at).toBeNull();
    expect(after.phone.state).toBe("not_researched");
    expect(after.evidence_confirmed_at).not.toBeNull();
    const old = await save(work.permitId, work.updated_at, draft(work.name));
    expect(old.result?.status).toBe("stale");
  });

  it("a corrected description clears evidence taken from the permit record only", async () => {
    const fromPermit = await started();
    await correct(fromPermit.permitId, { description: "Warehouse racking." });
    let after = await lead(fromPermit.leadId);
    expect(after.evidence_confirmed_at).toBeNull();
    expect(after.address_confirmed_at).not.toBeNull();
    expect(after.phone.state).toBe("verified");

    const permitId = await addPermit();
    const { result } = await save(permitId, null, draft(unique(), { evidenceSource: "phone_call" }));
    await correct(permitId, { description: "Warehouse racking." });
    after = await lead(result!.leadId!);
    expect(after.evidence_confirmed_at).not.toBeNull();
  });
});

describe("grouping permits under one lead", () => {
  const act = async (
    fn: "attach_permit" | "detach_permit" | "set_main_permit",
    leadId: string,
    permitId: string,
    version?: string,
  ) => {
    const { data, error } = await admin.client.rpc(fn, {
      p_lead_id: leadId,
      p_version: version ?? (await lead(leadId)).updated_at,
      p_permit_id: permitId,
    });
    if (error) throw error;
    return data;
  };

  it("suggests, attaches, changes the main permit and detaches", async () => {
    const work = await started(unique(), `700 ${RUN} Court, Suite 140`);
    const second = await addPermit(`700 ${RUN} Court Ste 145`);

    const similar = await admin.client.rpc("similar_leads", { p_permit_id: second });
    expect(similar.data?.map((row) => row.lead_id)).toContain(work.leadId);
    const nearby = await admin.client.rpc("permits_nearby", { p_permit_id: work.permitId });
    expect(nearby.data?.map((row) => row.permit_id)).toEqual([second]);

    expect(await act("attach_permit", work.leadId, second, "2000-01-01T00:00:00Z")).toBe("stale");
    expect(await act("attach_permit", work.leadId, second)).toBe("saved");
    expect((await permit(second)).research_status).toBe("in_research");
    expect((await lead(work.leadId)).permits).toHaveLength(2);

    expect(await act("detach_permit", work.leadId, work.permitId)).toBe("main");
    // A different suite on the new main permit means the address needs confirming again.
    expect(await act("set_main_permit", work.leadId, second)).toBe("saved");
    let after = await lead(work.leadId);
    expect(after.main_permit_id).toBe(second);
    expect(after.address_confirmed_at).toBeNull();
    expect(after.phone.state).toBe("not_researched");

    expect(await act("detach_permit", work.leadId, work.permitId)).toBe("saved");
    after = await lead(work.leadId);
    expect(after.permits).toEqual([{ permit_id: second }]);
    expect((await permit(work.permitId)).research_status).toBe("in_research");
  });

  it("never puts one permit in two leads", async () => {
    const a = await started();
    const b = await started();
    expect(await act("attach_permit", a.leadId, b.permitId)).toBe("locked");
    expect(await act("set_main_permit", a.leadId, b.permitId)).toBe("locked");
  });

  it("won't save research on a removed permit", async () => {
    const permitId = await addPermit();
    await service.from("permits").update({ removed_at: new Date().toISOString() }).eq("id", permitId);
    expect((await save(permitId, null, draft(unique()))).result?.status).toBe("locked");
  });
});
