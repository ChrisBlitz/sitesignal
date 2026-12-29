import "server-only";
import { createClient } from "@/lib/supabase/server";

/** Everything the admin Billing screen shows. */
export async function adminBilling() {
  const supabase = await createClient();
  const [companies, due, log, flags] = await Promise.all([
    supabase.rpc("billing_overview"),
    supabase.rpc("refunds_due"),
    supabase.rpc("refund_log"),
    supabase
      .from("billing_flags")
      .select("id, company_id, detail, ref")
      .order("id", { ascending: false })
      .limit(20),
  ]);
  const failed = companies.error ?? due.error ?? log.error ?? flags.error;
  if (failed) throw new Error("Could not load billing", { cause: failed });
  return { companies: companies.data!, due: due.data!, log: log.data!, flags: flags.data! };
}

export async function myRefunds() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_refunds");
  if (error) throw new Error("Could not load your refunds", { cause: error });
  return data;
}
