import "server-only";
import { Resend } from "resend";
import { sendOutcome, type EmailSettings, type SendOutcome } from "./rules";

const TIMEOUT_MS = 15_000;

/** One email. The same key with the same content is only ever sent once by the provider. */
export async function sendEmail(
  settings: EmailSettings,
  email: { to: string; subject: string; html: string; text: string },
  idempotencyKey: string,
): Promise<SendOutcome> {
  try {
    const client = new Resend(settings.apiKey, { baseUrl: settings.baseUrl });
    return sendOutcome(
      await client.emails.send(
        { from: settings.from, ...email },
        { idempotencyKey, signal: AbortSignal.timeout(TIMEOUT_MS) },
      ),
    );
  } catch {
    return { kind: "unknown", error: "The email service didn't answer in time." };
  }
}
