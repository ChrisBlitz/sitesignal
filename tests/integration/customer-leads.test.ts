import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ownerUpdate } from "../helpers/database";
import {
  anonClient,
  cleanUp,
  completeDraft,
  createAdmin,
  loudounAuthority,
  retirePermits,
  saveSettings,
  serviceClient,
  signUpConfirmed,
  subscribe,
} from "../helpers/supabase";

const service = serviceClient();
const RUN = `CL-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let authority: Awaited<ReturnType<typeof loudounAuthority>>;
let next = 0;

beforeAll(async () => {
  authority = await loudounAuthority();
  admin = await createAdmin();
  users.push(admin.userId);
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

async function company() {
  const account = await signUpConfirmed({
    full_name: "Owner",
    company_name: `${RUN} Co ${next++}`,
  });
  users.push(account.userId);
  const saved = await saveSettings(account.client, { p_specialties: ["office", "medical"] });
  if (saved.error) throw saved.error;
  const { data } = await account.client.from("companies").select("id").single();
  await subscribe(data!.id);
  return { ...account, id: data!.id };
}

async function lead() {
  const n = next++;
  const permit = await service
    .from("permits")
    .insert({
      permit_number: `${RUN}-${n}`,
      issuing_authority_id: authority.id,
      address: `${n} ${RUN} Street`,
      city: "Ashburn",
      county_id: authority.county_id,
      project_type: "tenant_improvement",
      issue_date: "2026-02-24",
      description: "Twelve exam rooms.",
      source_url: "https://records.test.example/1",
    })
    .select("id")
    .single();
  if (permit.error) throw permit.error;
  const saved = await admin.client.rpc("save_research", {
    p_permit_id: permit.data.id,
    p_version: null as never,
    p_values: {
      ...completeDraft(`${RUN} Practice ${n}`),
      details: { decisionMaker: { value: "Renee Calloway", source: "verified" } },
    },
  });
  if (saved.error) throw saved.error;
  const id = (saved.data as { leadId: string }).leadId;
  const qualified = await admin.client.rpc("qualify_lead", {
    p_lead_id: id,
    p_version: await version(id),
  });
  if (qualified.error) throw qualified.error;
  return { id, permitId: permit.data.id };
}

const version = async (leadId: string) =>
  (await service.from("leads").select("updated_at").eq("id", leadId).single()).data!.updated_at;

async function assign(leadId: string, companyId: string) {
  const { data, error } = await admin.client.rpc("assign_lead", {
    p_lead_id: leadId,
    p_company_id: companyId,
    p_version: await version(leadId),
  });
  if (error) throw error;
  expect(data).toBe("assigned");
}

async function send(leadId: string, companyId: string) {
  await assign(leadId, companyId);
  const sent = ownerUpdate(
    "lead_assignments",
    { delivered_at: new Date().toISOString() },
    { lead_id: leadId, company_id: companyId },
  );
  expect(sent.error).toBeNull();
}

async function mine(client: ReturnType<typeof anonClient>) {
  const { data, error } = await client.rpc("my_leads");
  if (error) throw error;
  return data;
}

describe("a company's leads", () => {
  it("are the ones sent to it, not those only assigned", async () => {
    const [a, b] = [await company(), await company()];
    const [sent, waiting, theirs] = [await lead(), await lead(), await lead()];
    await send(sent.id, a.id);
    await assign(waiting.id, a.id);
    await send(theirs.id, b.id);

    const rows = await mine(a.client);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      incorrect: false,
      business_type: "medical_office",
      county: "Loudoun",
      has_phone: true,
      has_email: false,
      has_name: true,
    });
    expect(rows[0].lead).toMatchObject({
      description: "Twelve exam rooms.",
      state: "VA",
      reviewedAt: expect.any(String),
      evidenceConfirmedAt: expect.any(String),
    });
    // Another company's lead, asked for by its id, is simply not there.
    const other = (await mine(b.client))[0];
    const peek = await a.client.rpc("my_leads").eq("id", other.id);
    expect(peek.data).toEqual([]);
  });

  it("carry nothing about other companies, admins or unverified contacts", async () => {
    const [a, b] = [await company(), await company()];
    const one = await lead();
    await send(one.id, a.id);
    await send(one.id, b.id);
    const text = JSON.stringify(await mine(a.client));
    for (const hidden of [b.id, one.id, admin.userId, admin.email, "assigned_by", "checkedBy"]) {
      expect(text).not.toContain(hidden);
    }
  });

  it("stay as sent through later research, and say when found wrong", async () => {
    const a = await company();
    const one = await lead();
    await send(one.id, a.id);
    const before = (await mine(a.client))[0].lead;

    await admin.client.rpc("reopen_research", {
      p_permit_id: one.permitId,
      p_version: await version(one.id),
      p_reason: "Internal: checking again",
    });
    expect((await mine(a.client))[0]).toMatchObject({ incorrect: false, lead: before });

    await admin.client.rpc("mark_lead_incorrect", {
      p_lead_id: one.id,
      p_version: await version(one.id),
      p_reason: "Internal: the manager had left",
    });
    const after = await mine(a.client);
    expect(after[0]).toMatchObject({ incorrect: true, lead: before });
    expect(JSON.stringify(after)).not.toContain("Internal:");
  });

  it("stay readable while the company is blocked", async () => {
    const a = await company();
    await send((await lead()).id, a.id);
    await admin.client.rpc("set_company_block", {
      p_company_id: a.id,
      p_blocked: true,
      p_reason: "Test",
    });
    expect(await mine(a.client)).toHaveLength(1);
  });

  it("end with the session", async () => {
    const a = await company();
    await send((await lead()).id, a.id);
    const token = (await a.client.auth.getSession()).data.session!.access_token;
    await a.client.auth.signOut();
    const stale = anonClient();
    const { data } = await stale.rpc("my_leads").setHeader("Authorization", `Bearer ${token}`);
    expect(data).toEqual([]);
  });

  it("can't be reached by visitors, or through the tables", async () => {
    const a = await company();
    const one = await lead();
    await send(one.id, a.id);
    expect((await anonClient().rpc("my_leads")).error?.code).toBe("42501");
    for (const table of ["lead_assignments", "leads", "lead_contacts", "lead_permits"] as const) {
      expect((await a.client.from(table).select("*")).data).toEqual([]);
    }
    expect((await mine(admin.client)).length).toBe(0);
  });
});
