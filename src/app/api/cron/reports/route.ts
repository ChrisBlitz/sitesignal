import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { emailSettings } from "@/lib/resend/rules";
import { pingHeartbeat } from "@/lib/reports/heartbeat";
import { runReportJob } from "@/lib/reports/job";
import { supabaseEnv } from "@/lib/supabase/env";
import type { Database } from "@/types/database";

/*
 * Called by the scheduler (vercel.json), which sends CRON_SECRET. It does nothing
 * unless an admin has turned automatic delivery on. The answer holds counts only.
 */

export const maxDuration = 60;

function authorised(header: string | null, secret: string) {
  const given = Buffer.from(header ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 16) return new Response("Not set up", { status: 503 });
  if (!authorised(request.headers.get("authorization"), secret)) {
    return new Response("Not allowed", { status: 401 });
  }
  const settings = emailSettings(process.env);
  if (!settings) return new Response("Email isn't set up", { status: 503 });
  const { url, publishableKey } = supabaseEnv();
  const database = createClient<Database>(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  try {
    const run = await runReportJob({
      database,
      settings,
      appUrl: process.env.NEXT_PUBLIC_APP_URL,
      alertTo: process.env.ALERT_EMAIL,
    });
    const counts: Record<string, number> = {};
    for (const { outcome } of run.outcomes) counts[outcome] = (counts[outcome] ?? 0) + 1;
    await pingHeartbeat(process.env.HEARTBEAT_URL);
    return Response.json({
      result: run.result,
      enabled: run.enabled,
      counts,
      deferred: run.deferred,
    });
  } catch (error) {
    console.error("Report job failed", error);
    return new Response("The job failed", { status: 500 });
  }
}
