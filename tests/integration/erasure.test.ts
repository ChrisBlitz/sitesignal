import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prove, SENDING_SECRET } from "../helpers/fake-resend";
import { leadVersion, sendReport, subscribedCompany } from "../helpers/sent-lead";
import {
  cleanUp,
  completeDraft,
  createAdmin,
  loudounAuthority,
  retirePermits,
  serviceClient,
} from "../helpers/supabase";

// What erasing a contact reaches, and what is remembered. Every value is made up.
const service = serviceClient();
const RUN = `ERA-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let companies: Awaited<ReturnType<typeof subscribedCompany>>[];

// Removals are remembered for good, so each run needs numbers of its own.
let next = Date.now() % 9000;
const number = () => `703-${String(200 + (next % 700))}-${String(1000 + (next++ % 9000))}`;

beforeAll(async () => {
  admin = await createAdmin();
  users.push(admin.userId);
  companies = [
    await subscribedCompany(`${RUN} One`, users),
    await subscribedCompany(`${RUN} Two`, users),
  ];
  const stored = await service.rpc("set_sending_secret", { p_secret: SENDING_SECRET });
  if (stored.error) throw stored.error;
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

async function permit(suffix: string, address = `${RUN} ${suffix} Street`) {
  const authority = await loudounAuthority();
  const { data, error } = await service
    .from("permits")
    .insert({
      permit_number: `${RUN}-${suffix}`,
      issuing_authority_id: authority.id,
      address,
      city: "Ashburn",
      county_id: authority.county_id,
      project_type: "tenant_improvement",
      issue_date: "2026-02-24",
      description: "Automated test record.",
      source_url: "https://records.example.com/1",
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

/** A researched lead with this verified phone, and an email when given. */
async function lead(permitId: string, name: string, phone: string, email = "") {
  const draft = completeDraft(name);
  draft.contacts.phone = { ...draft.contacts.phone, value: phone };
  if (email) draft.contacts.email = { value: email, state: "verified", confirmation: "now" };
  const saved = await admin.client.rpc("save_research", {
    p_permit_id: permitId,
    p_version: null as never,
    p_values: draft,
  });
  if (saved.error) throw saved.error;
  return (saved.data as { leadId: string }).leadId;
}

const qualify = async (id: string) =>
  (await admin.client.rpc("qualify_lead", { p_lead_id: id, p_version: await leadVersion(id) })).data;

/** The same number recorded against a business confirmed at the permit. */
async function recorded(permitId: string, name: string, value: string) {
  const added = await admin.client.rpc("add_business_candidate", {
    p_permit_id: permitId,
    p_business_id: null as never,
    p_values: { name, role: "unknown" },
  });
  if (added.error) throw added.error;
  const { candidateId } = added.data as { candidateId: string };
  const row = async () =>
    (await service.from("business_candidates").select("*").eq("id", candidateId).single()).data!;
  await admin.client.rpc("decide_business_candidate", {
    p_candidate_id: candidateId,
    p_version: (await row()).updated_at,
    p_status: "confirmed",
    p_role: "owner",
    p_note: "Test",
  });
  const businessId = (await row()).business_id;
  const add = async () => {
    const { data, error } = await admin.client.rpc("add_business_contact", {
      p_permit_id: permitId,
      p_business_id: businessId,
      p_values: {
        kind: "phone",
        value,
        sourceKind: "business_website",
        sourceUrl: "https://business.example.com/contact",
        namesLocation: true,
        observedOn: new Date().toISOString().slice(0, 10),
      },
    });
    if (error) throw error;
    return (data as { contactId: string }).contactId;
  };
  return { id: await add(), add };
}

const contact = async (id: string) =>
  (await service.from("business_contacts").select("*").eq("id", id).single()).data!;
const flag = async (id: string, value: string, reason = "Test") =>
  admin.client.rpc("flag_contact", {
    p_contact_id: id,
    p_version: (await contact(id)).updated_at,
    p_flag: value,
    p_reason: reason,
  });
const erase = async (id: string) =>
  expect(
    (await admin.client.rpc("erase_contact", { p_contact_id: id, p_version: (await contact(id)).updated_at })).data,
  ).toBe("saved");

const phones = async (leadId: string) =>
  (await service.from("lead_contacts").select("*").eq("lead_id", leadId).eq("type", "phone").single()).data!;
const qualifiedAt = async (leadId: string) =>
  (await service.from("leads").select("qualified_at").eq("id", leadId).single()).data!.qualified_at;
const assign = async (leadId: string, companyId: string) =>
  (
    await admin.client.rpc("assign_lead", {
      p_lead_id: leadId,
      p_company_id: companyId,
      p_version: await leadVersion(leadId),
    })
  ).data;

describe("erasing a contact a lead holds", () => {
  it("removes it from an unsent lead and returns that lead to research", async () => {
    const value = number();
    const permitId = await permit("A");
    const id = await lead(permitId, `${RUN} Alpha`, value);
    expect(await qualify(id)).toEqual({ status: "qualified" });
    await erase((await recorded(permitId, `${RUN} Alpha`, value)).id);

    expect(await phones(id)).toMatchObject({ value: "", state: "not_researched", checked_at: null });
    expect(await qualifiedAt(id)).toBeNull();
    expect((await service.from("permits").select("research_status").eq("id", permitId).single()).data!)
      .toEqual({ research_status: "in_research" });
    const events = await service.from("lead_events").select("*").eq("lead_id", id).eq("kind", "returned_by_correction");
    expect(events.data).toHaveLength(1);
    expect(JSON.stringify(events.data![0].snapshot)).not.toContain(value);
  });

  it("keeps a lead qualified when another verified contact remains", async () => {
    const value = number();
    const permitId = await permit("B");
    const id = await lead(permitId, `${RUN} Beta`, value, `${RUN.toLowerCase()}@beta.example.com`);
    expect(await qualify(id)).toEqual({ status: "qualified" });
    await erase((await recorded(permitId, `${RUN} Beta`, value)).id);
    expect((await phones(id)).value).toBe("");
    expect(await qualifiedAt(id)).not.toBeNull();
  });

  it("leaves what was delivered as it was, and never sends it to anyone else", async () => {
    const value = number();
    const permitId = await permit("C");
    const id = await lead(permitId, `${RUN} Gamma`, value);
    expect(await qualify(id)).toEqual({ status: "qualified" });
    await sendReport(admin, [id], companies[0].id);
    const delivered = async () =>
      (await service.from("lead_assignments").select("delivered").eq("lead_id", id).single()).data;
    const before = await delivered();
    await erase((await recorded(permitId, `${RUN} Gamma`, value)).id);

    expect(await delivered()).toEqual(before);
    expect((await phones(id)).value).toBe(value);
    expect(await assign(id, companies[1].id)).toBe("contact_removed");
  });

  it("holds an email already written down but not yet sent", async () => {
    const value = number();
    const permitId = await permit("D");
    const id = await lead(permitId, `${RUN} Delta`, value);
    expect(await qualify(id)).toEqual({ status: "qualified" });
    const company = companies[1].id;
    expect(await assign(id, company)).toBe("assigned");
    const draft = await admin.client.rpc("report_draft", { p_company_id: company });
    const begun = await admin.client.rpc("begin_report_send", {
      p_company_id: company,
      p_fingerprint: (draft.data as { fingerprint: string }).fingerprint,
      p_subject: "Test report",
      p_html: "<p>Test report</p>",
      p_text: "Test report",
    });
    const { id: sendId } = begun.data as { id: string };
    await erase((await recorded(permitId, `${RUN} Delta`, value)).id);

    const claimed = await admin.client.rpc("claim_send", {
      p_send_id: sendId,
      p_proof: prove(`claim.${sendId}`),
    });
    expect(claimed.data).toEqual({ result: "held" });
    // Part of a send that isn't settled, so the lead itself is left as it is.
    expect((await phones(id)).value).toBe(value);
  });
});

describe("what is remembered about a removed number", () => {
  it("keeps a do-not-contact request through erasure", async () => {
    const value = number();
    const permitId = await permit("E");
    const first = await recorded(permitId, `${RUN} Epsilon`, value);
    expect((await flag(first.id, "do_not_contact", "Asked us not to")).error).toBeNull();
    await erase(first.id);

    // Typed straight onto a lead, it is still reported.
    const id = await lead(await permit("E2"), `${RUN} Epsilon Two`, value);
    const concerns = await admin.client.rpc("lead_review", { p_lead_id: id });
    expect(JSON.stringify(concerns.data)).toContain("marked do not contact before");

    const again = await first.add();
    expect(await contact(again)).toMatchObject({ flag: "do_not_contact" });
  });

  it("treats an erased number as doubtful until an admin clears it", async () => {
    const value = number();
    const permitId = await permit("F");
    const first = await recorded(permitId, `${RUN} Zeta`, value);
    await erase(first.id);
    const id = await lead(await permit("F2"), `${RUN} Zeta Two`, value);
    expect(await qualify(id)).toEqual({ status: "qualified" });
    expect(await assign(id, companies[0].id)).toBe("contact_removed");

    const again = await first.add();
    expect(await contact(again)).toMatchObject({ flag: "needs_review" });
    expect((await flag(again, "none", "The business asked to be listed again")).error).toBeNull();
    expect(await assign(id, companies[0].id)).not.toBe("contact_removed");
  });
});

describe("a name nobody recorded", () => {
  it("is caught by a shared phone at the same location, until someone checks", async () => {
    const value = number();
    const address = `${RUN} G Street`;
    const first = await lead(await permit("G1", address), `${RUN} Harbor`, value);
    expect(await qualify(first)).toEqual({ status: "qualified" });
    const second = await lead(await permit("G2", address), `${RUN} Unrelated Name`, value);
    expect(await qualify(second)).toEqual({ status: "duplicate_name", leadId: first });
  });

  it("leaves the same number at another location alone", async () => {
    const value = number();
    const first = await lead(await permit("H1"), `${RUN} Chain`, value);
    expect(await qualify(first)).toEqual({ status: "qualified" });
    const second = await lead(await permit("H2"), `${RUN} Chain Branch`, value);
    expect(await qualify(second)).toEqual({ status: "qualified" });
  });
});
