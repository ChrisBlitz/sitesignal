import { existsSync } from "node:fs";

// The local Supabase mail catcher. Nothing is ever really sent.
// MAILPIT_URL, here or in .env.local, points the tests at a second local stack.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const MAIL = `${process.env.MAILPIT_URL ?? "http://127.0.0.1:54324"}/api/v1`;

export type LinkType = "email" | "recovery";

/** The confirm link in the newest message of this type sent to an address. */
export async function mailedLink(to: string, type: LinkType, timeoutMs = 15_000): Promise<URL> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = await fetch(`${MAIL}/search?query=${encodeURIComponent(`to:${to}`)}`);
    const list = (await found.json()) as { messages: { ID: string }[] };
    for (const summary of list.messages) {
      const message = (await (await fetch(`${MAIL}/message/${summary.ID}`)).json()) as {
        HTML: string;
      };
      const href = /href="([^"]+)"/.exec(message.HTML)?.[1]?.replaceAll("&amp;", "&");
      if (href?.includes(`type=${type}`)) return new URL(href);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`No ${type} message for the address`);
}
