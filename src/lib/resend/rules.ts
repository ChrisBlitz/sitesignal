/*
 * Who may be emailed, and what the provider's answer means. Pure, so the rules
 * that keep real mail from leaving a development machine are tested directly.
 */

export interface EmailSettings {
  apiKey: string;
  from: string;
  baseUrl: string;
  /** Shows the database that a result came from this server's own call. */
  proofSecret: string;
  /** True when any address may be written to. */
  unrestricted: boolean;
  /** Addresses, or "@domain", that may be written to otherwise. */
  allowList: string[];
}

const PROVIDER = "https://api.resend.com";
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

/** Null when email isn't set up, or is set up in a way that isn't safe to use. */
export function emailSettings(env: Record<string, string | undefined>): EmailSettings | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  const proofSecret = env.REPORT_SENDING_SECRET?.trim();
  if (!apiKey || !from || !proofSecret || proofSecret.length < 32) return null;
  const override = env.RESEND_BASE_URL?.trim().replace(/\/$/, "");
  // The only other place mail may go is a stand-in on this machine.
  if (override && override !== PROVIDER && !LOCAL.test(override)) return null;
  const baseUrl = override || PROVIDER;
  return {
    apiKey,
    from,
    proofSecret,
    baseUrl,
    unrestricted: LOCAL.test(baseUrl) || env.VERCEL_ENV === "production",
    allowList: (env.EMAIL_ALLOW_LIST ?? "")
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  };
}

export function mayEmail(settings: EmailSettings, address: string): boolean {
  if (settings.unrestricted) return true;
  const wanted = address.trim().toLowerCase();
  const domain = wanted.slice(wanted.lastIndexOf("@"));
  return settings.allowList.some((entry) => entry === wanted || entry === domain);
}

export type SendOutcome =
  | { kind: "accepted"; id: string }
  /** The provider says it did not take the email. */
  | { kind: "rejected"; error: string }
  /** It may or may not have taken it. */
  | { kind: "unknown"; error: string };

/** Refusals that happen before an email is accepted. Anything else is in doubt. */
const REJECTIONS = [400, 401, 403, 404, 405, 422, 429];

export function sendOutcome(result: {
  data: { id?: string } | null;
  error: { name?: string; message?: string; statusCode?: number | null } | null;
}): SendOutcome {
  if (!result.error && result.data?.id) return { kind: "accepted", id: result.data.id };
  const status = result.error?.statusCode;
  const error = result.error?.message || "The email service gave no answer.";
  return status && REJECTIONS.includes(status)
    ? { kind: "rejected", error }
    : { kind: "unknown", error };
}
