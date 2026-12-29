import { createClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { stripeClient } from "@/lib/stripe/client";
import { handleEvent } from "@/lib/stripe/events";
import { stripeSettings } from "@/lib/stripe/rules";
import { supabaseEnv } from "@/lib/supabase/env";
import type { Database } from "@/types/database";

/**
 * Stripe's notifications. The signature is checked here; the database is written
 * with the publishable key and the app's proof, so no server key is held.
 */
export async function POST(request: Request) {
  const settings = stripeSettings(process.env);
  if (!settings) return new Response("Billing isn't set up.", { status: 503 });
  const body = await request.text();
  if (body.length > 500_000) return new Response("Too large.", { status: 413 });

  const stripe = stripeClient(settings);
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      body,
      request.headers.get("stripe-signature") ?? "",
      settings.webhookSecret,
    );
  } catch {
    return new Response("Bad signature.", { status: 401 });
  }

  const { url, publishableKey } = supabaseEnv();
  const database = createClient<Database>(url, publishableKey, { auth: { persistSession: false } });
  try {
    const result = await handleEvent(stripe, database, settings, event);
    // Not recorded: Stripe tries again later.
    if (result === "not_set_up") return new Response("Billing isn't set up.", { status: 503 });
    return Response.json({ result });
  } catch (error) {
    console.error("Stripe webhook failed", event.id, event.type, error);
    return new Response("Try again later.", { status: 500 });
  }
}
