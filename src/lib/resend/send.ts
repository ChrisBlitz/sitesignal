import "server-only";
import { Resend } from "resend";
import { sendOutcome, type EmailSettings, type SendOutcome } from "./rules";

const TIMEOUT_MS = 15_000;

/** One email. The same key with the same content is only ever sent once by the provider. */
export async function sendEmail(
  settings: EmailSettings,
  email: { to: string; subject: string; html: string; text: string },
  idempotencyKey: string,
  /** The kind of mail, which comes back on the provider's notifications. */
  tag = "report_send",
): Promise<SendOutcome> {
  try {
    const client = new Resend(settings.apiKey, { baseUrl: settings.baseUrl });
    return sendOutcome(
      await client.emails.send(
        // The tag comes back on the provider's notifications, so they name the send.
        { from: settings.from, ...email, tags: [{ name: tag, value: idempotencyKey }] },
        { idempotencyKey, signal: AbortSignal.timeout(TIMEOUT_MS) },
      ),
    );
  } catch {
    return { kind: "unknown", error: "The email service didn't answer in time." };
  }
}
