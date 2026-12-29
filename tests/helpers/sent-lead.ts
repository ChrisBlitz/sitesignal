import { ownerUpdate } from "./database";
import { prove, SENDING_SECRET } from "./fake-resend";
import {
  completeDraft,
  createAdmin,
  loudounAuthority,
  saveSettings,
  serviceClient,
  signUpConfirmed,
  subscribe,
} from "./supabase";

type Admin = Awaited<ReturnType<typeof createAdmin>>;

/** An onboarded, subscribed company that does both specialties. */
export async function subscribedCompany(name: string, users: string[]) {
  const account = await signUpConfirmed({ full_name: "Dana Owner", company_name: name });
  users.push(account.userId);
  const saved = await saveSettings(account.client, { p_specialties: ["office", "medical"] });
  if (saved.error) throw saved.error;
  const { data } = await account.client.from("companies").select("id").single();
  await subscribe(data!.id);
  return { ...account, id: data!.id, name };
}

export const leadVersion = async (leadId: string) =>
  (await serviceClient().from("leads").select("updated_at").eq("id", leadId).single()).data!
    .updated_at;

export async function qualifiedLead(admin: Admin, number: string, name: string) {
  const authority = await loudounAuthority();
  const permit = await serviceClient()
    .from("permits")
    .insert({
      permit_number: number,
      issuing_authority_id: authority.id,
      address: `${number} Street`,
      city: "Ashburn",
      county_id: authority.county_id,
      project_type: "tenant_improvement",
      issue_date: "2026-02-24",
      description: "Automated test record.",
      source_url: "https://records.example.com/1",
    })
    .select("id")
    .single();
  if (permit.error) throw permit.error;
  const saved = await admin.client.rpc("save_research", {
    p_permit_id: permit.data.id,
    p_version: null as never,
    p_values: completeDraft(name),
  });
  if (saved.error) throw saved.error;
  const id = (saved.data as { leadId: string }).leadId;
  const qualified = await admin.client.rpc("qualify_lead", {
    p_lead_id: id,
    p_version: await leadVersion(id),
  });
  if (qualified.error) throw qualified.error;
  return { id, permitId: permit.data.id, name };
}

/**
 * Assigns a lead and marks it sent, as reports will from M15. Returns the
 * assignment's id. The default is a moment ago: the database's clock can sit
 * just behind this machine's, and a lead not yet delivered can't be disputed.
 */
export async function send(
  admin: Admin,
  leadId: string,
  companyId: string,
  at = new Date(Date.now() - 5000),
) {
  const assigned = await admin.client.rpc("assign_lead", {
    p_lead_id: leadId,
    p_company_id: companyId,
    p_version: await leadVersion(leadId),
  });
  if (assigned.data !== "assigned") throw new Error(`Not assigned: ${assigned.data}`);
  const sent = ownerUpdate(
    "lead_assignments",
    { delivered_at: at.toISOString() },
    { lead_id: leadId, company_id: companyId },
  );
  if (sent.error) throw new Error(sent.error.message);
  const { data } = await serviceClient()
    .from("lead_assignments")
    .select("id")
    .eq("lead_id", leadId)
    .eq("company_id", companyId)
    .single();
  return data!.id;
}

/**
 * Assigns the leads and records a report of them as sent, through the functions
 * the app uses, without any email. Returns the send's id.
 */
export async function sendReport(admin: Admin, leadIds: string[], companyId: string, intro = "") {
  const stored = await serviceClient().rpc("set_sending_secret", { p_secret: SENDING_SECRET });
  if (stored.error) throw stored.error;
  for (const leadId of leadIds) {
    const assigned = await admin.client.rpc("assign_lead", {
      p_lead_id: leadId,
      p_company_id: companyId,
      p_version: await leadVersion(leadId),
    });
    if (assigned.data !== "assigned") throw new Error(`Not assigned: ${assigned.data}`);
  }
  if (intro) {
    const report = await serviceClient()
      .from("reports")
      .select("version")
      .eq("company_id", companyId)
      .maybeSingle();
    await admin.client.rpc("save_report_intro", {
      p_company_id: companyId,
      p_version: report.data?.version ?? 0,
      p_intro: intro,
    });
  }
  const draft = await admin.client.rpc("report_draft", { p_company_id: companyId });
  if (draft.error) throw draft.error;
  const begun = await admin.client.rpc("begin_report_send", {
    p_company_id: companyId,
    p_fingerprint: (draft.data as { fingerprint: string }).fingerprint,
    p_subject: "Test report",
    p_html: "<p>Test report</p>",
    p_text: "Test report",
  });
  const { result, id: sendId } = (begun.data ?? {}) as { result?: string; id?: string };
  if (!sendId) throw new Error(`Not started: ${result ?? begun.error?.message}`);
  await admin.client.rpc("claim_send", { p_send_id: sendId, p_proof: prove(`claim.${sendId}`) });
  const message = `test-${sendId}`;
  const done = await admin.client.rpc("record_send_accepted", {
    p_send_id: sendId,
    p_message_id: message,
    p_proof: prove(`accepted.${sendId}.${message}`),
  });
  if (done.data !== "sent") throw new Error(`Not sent: ${done.error?.message}`);
  return sendId;
}
