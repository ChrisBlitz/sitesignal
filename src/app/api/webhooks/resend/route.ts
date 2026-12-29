import { createClient } from "@supabase/supabase-js";
import { supabaseEnv } from "@/lib/supabase/env";
import type { Database } from "@/types/database";

/*
 * What the email provider reports about mail it accepted. The database checks the
 * signature against the exact body, so this needs no privileged key, and nothing
 * here is believed or recorded on its own say-so.
 */

const MAX_BYTES = 100_000;

const ANSWERS: Record<string, [number, string]> = {
  recorded: [200, "Recorded"],
  // Other events are acknowledged so the provider stops repeating them.
  ignored: [200, "Ignored"],
  bad_signature: [401, "Bad signature"],
  bad_event: [400, "Unrecognised event"],
  not_set_up: [503, "Not set up"],
};

export async function POST(request: Request) {
  const payload = await request.text();
  if (payload.length > MAX_BYTES) return new Response("Too large", { status: 413 });
  const { url, publishableKey } = supabaseEnv();
  const database = createClient<Database>(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await database.rpc("receive_email_event", {
    p_event_id: request.headers.get("svix-id") ?? "",
    p_timestamp: request.headers.get("svix-timestamp") ?? "",
    p_signature: request.headers.get("svix-signature") ?? "",
    p_payload: payload,
  });
  // A failure makes the provider try again later.
  const [status, message] = (!error && ANSWERS[data]) || [500, "Could not record it"];
  return new Response(message, { status });
}
