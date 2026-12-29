import { loadFindings, toCsv } from "@/lib/enrichment/report";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export async function GET(): Promise<Response> {
  await requireAdmin();
  const now = new Date();
  return new Response(toCsv(await loadFindings(await createClient(), now)), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="research-${now.toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
