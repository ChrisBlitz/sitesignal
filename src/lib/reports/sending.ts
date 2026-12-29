import "server-only";
import { createHash, createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sentLeadSchema } from "@/lib/customer-leads/sent-lead";
import { mayEmail, type EmailSettings } from "@/lib/resend/rules";
import { sendEmail } from "@/lib/resend/send";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";
import { renderReportEmail, reportLink } from "./email";
import { parseDraft } from "./queries";

export type SendResult =
  | { sent: true }
  /** `unconfirmed` may be tried again with the same key; `refused` left nothing behind. */
  | { error: string; kind?: "refused" | "unconfirmed" | "held" | "expired" };

const NOTHING = "Nothing was sent.";
const UNCONFIRMED =
  "We couldn't confirm that the email was accepted. Its leads are held until this is settled below.";

export const notAllowed = (address: string) =>
  `This system may not email ${address}. Outside production only allowed addresses receive mail.`;

export const prove = (settings: EmailSettings, message: string) =>
  createHmac("sha256", settings.proofSecret).update(message).digest("hex");

const NOT_STORED = `${NOTHING} The sending secret doesn't match the database. Run pnpm email:secrets.`;

/** How the scheduled job reaches the database: with no signed-in user. */
export type JobDatabase = SupabaseClient<Database>;

/**
 * Takes one attempt at a send already written down, and records what happened.
 * The scheduled job passes its own connection; an admin's session is the default.
 */
export async function deliver(
  sendId: string,
  settings: EmailSettings,
  job?: JobDatabase,
): Promise<SendResult> {
  // An admin's session and the job call different functions. The job's also carry
  // a signature that expires, since it has no session that would.
  const session = job ? null : await createClient();
  const timed = (action: string) => {
    const at = Math.floor(Date.now() / 1000);
    return { p_at: at, p_job_proof: prove(settings, `job.${action}.${at}`) };
  };
  const claiming = { p_send_id: sendId, p_proof: prove(settings, `claim.${sendId}`) };
  const claim = job
    ? await job.rpc("job_claim", { ...claiming, ...timed(`claim.${sendId}`) })
    : await session!.rpc("claim_send", claiming);
  if (claim.error) return { error: `${NOTHING} Try again in a minute.` };
  const taken = claim.data as {
    result: string;
    to: string;
    subject: string;
    html: string;
    text: string;
  };
  if (taken.result === "not_set_up") return { error: NOT_STORED };
  if (taken.result === "busy") return { error: "It is being sent right now. Wait a minute." };
  if (taken.result === "expired") {
    return {
      error: "Too long has passed to send it again safely. Settle it by hand below.",
      kind: "expired",
    };
  }
  if (taken.result === "held") {
    return {
      error: "Not sent again: a lead or the company no longer qualifies. Settle it by hand below.",
      kind: "held",
    };
  }
  if (taken.result !== "claimed") return { error: "It was already settled. Reload the page." };

  const outcome = mayEmail(settings, taken.to)
    ? await sendEmail(
        settings,
        { to: taken.to, subject: taken.subject, html: taken.html, text: taken.text },
        sendId,
      )
    : ({ kind: "rejected", error: notAllowed(taken.to) } as const);

  if (outcome.kind === "accepted") {
    const accepting = {
      p_send_id: sendId,
      p_message_id: outcome.id,
      p_proof: prove(settings, `accepted.${sendId}.${outcome.id}`),
    };
    const recorded = job
      ? await job.rpc("job_accepted", {
          ...accepting,
          ...timed(`accepted.${sendId}.${outcome.id}`),
        })
      : await session!.rpc("record_send_accepted", accepting);
    // The email left. Trying again is safe: the provider won't send it twice.
    if (recorded.error || recorded.data !== "sent") return { error: UNCONFIRMED, kind: "unconfirmed" };
    return { sent: true };
  }
  const rejected = outcome.kind === "rejected";
  const failing = {
    p_send_id: sendId,
    p_error: outcome.error,
    p_rejected: rejected,
    p_proof: prove(settings, `failed.${sendId}.${rejected}`),
  };
  const error = createHash("md5").update(outcome.error).digest("hex");
  const recorded = job
    ? await job.rpc("job_failed", { ...failing, ...timed(`failed.${sendId}.${rejected}.${error}`) })
    : await session!.rpc("record_send_failure", failing);
  if (!recorded.error && recorded.data === "failed") {
    return { error: `${NOTHING} The email service refused it: ${outcome.error}`, kind: "refused" };
  }
  return { error: UNCONFIRMED, kind: "unconfirmed" };
}

/** Writes down exactly what was previewed, then sends it. */
export async function sendReport(
  companyId: string,
  fingerprint: string,
  settings: EmailSettings,
): Promise<SendResult> {
  const supabase = await createClient();
  // Before anything is written down: a send that can't be recorded mustn't start.
  const ready = await supabase.rpc("sending_ready", { p_proof: prove(settings, "ready") });
  if (ready.error) return { error: `${NOTHING} Try again in a minute.` };
  if (!ready.data) return { error: NOT_STORED };
  const found = await supabase.rpc("report_draft", { p_company_id: companyId });
  if (found.error || !found.data) return { error: `${NOTHING} Try again in a minute.` };
  const draft = parseDraft(found.data);
  const changed = `${NOTHING} The report changed since you reviewed it. Check it again.`;
  if (draft.fingerprint !== fingerprint) return { error: changed };
  if (!mayEmail(settings, draft.recipientEmail)) {
    return { error: `${NOTHING} ${notAllowed(draft.recipientEmail)}` };
  }
  const leads = draft.items.filter((item) => !item.problem);
  if (!leads.length) return { error: `${NOTHING} It has no lead that can be sent.` };
  const email = renderReportEmail({
    recipientName: draft.recipientName,
    intro: draft.intro || null,
    leads: leads.map((item) => sentLeadSchema.parse(item.lead)),
    link: reportLink(process.env.NEXT_PUBLIC_APP_URL, fingerprint),
  });
  const begun = await supabase.rpc("begin_report_send", {
    p_company_id: companyId,
    p_fingerprint: fingerprint,
    p_subject: email.subject,
    p_html: email.html,
    p_text: email.text,
  });
  if (begun.error) return { error: `${NOTHING} Try again in a minute.` };
  const { result, id } = begun.data as { result: string; id?: string };
  if (result === "started" && id) return deliver(id, settings);
  const reasons: Record<string, string> = {
    in_flight: `${NOTHING} A send for this company is already under way.`,
    not_due: `${NOTHING} This company isn't owed a report right now.`,
    nothing: `${NOTHING} It has no lead that can be sent.`,
    no_recipient: `${NOTHING} The company has no email address.`,
    changed,
  };
  return { error: reasons[result] ?? `${NOTHING} Reload the page and try again.` };
}
