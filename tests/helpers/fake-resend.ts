import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";

/*
 * Stands in for the email provider on this machine, including the part that
 * matters most: the same key with the same body is accepted only once.
 */

export const FAKE_RESEND_URL = "http://127.0.0.1:3199";
export const WEBHOOK_SECRET = `whsec_${Buffer.from("a signing secret for tests only").toString("base64")}`;

export const SENDING_SECRET = "a sending secret used only by tests";

/** What the app signs to show a result is its own. */
export const prove = (message: string) =>
  createHmac("sha256", SENDING_SECRET).update(message).digest("hex");

export interface Received {
  key: string;
  body: { from: string; to: string; subject: string; html: string; text: string; tags?: { name: string; value: string }[] };
}

/** What the next request gets. "lost" takes the email and then answers with an error. */
export type Answer = "accept" | "reject" | "lost";

/** A second port lets a test file have its own, beside the one the app talks to. */
export async function fakeResend(port = 3199) {
  const requests: Received[] = [];
  const delivered = new Map<string, { id: string; body: string; to: string }>();
  const answers: Answer[] = [];

  const server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const reply = (status: number, value: object) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(value));
      };
      const key = String(request.headers["idempotency-key"] ?? "");
      requests.push({ key, body: JSON.parse(raw) });
      const answer = answers.shift() ?? "accept";
      if (answer === "reject") {
        return reply(422, { statusCode: 422, name: "validation_error", message: "Test refusal" });
      }
      const before = delivered.get(key);
      if (before && before.body !== raw) {
        return reply(409, { statusCode: 409, name: "invalid_idempotent_request", message: "Changed" });
      }
      const email = before ?? { id: randomUUID(), body: raw, to: JSON.parse(raw).to };
      delivered.set(key, email);
      if (answer === "lost") {
        return reply(500, { statusCode: 500, name: "application_error", message: "Test outage" });
      }
      reply(200, { id: email.id });
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));

  return {
    requests,
    /** How many separate emails would really have gone to this address. */
    deliveredTo: (to: string) => [...delivered.values()].filter((email) => email.to === to),
    next: (answer: Answer) => answers.push(answer),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** Headers signed the way the provider signs a webhook. */
export function signed(
  payload: string,
  id = `msg_${randomUUID()}`,
  secret = WEBHOOK_SECRET,
  at = Date.now(),
) {
  const timestamp = String(Math.floor(at / 1000));
  const signature = createHmac("sha256", Buffer.from(secret.replace("whsec_", ""), "base64"))
    .update(`${id}.${timestamp}.${payload}`)
    .digest("base64");
  return { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}` };
}
