"use server";

import { revalidatePath } from "next/cache";
import { requireCustomer } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { profileSchema } from "@/lib/validation/account";

/** Saves the signed-in user's own name. */
export async function saveProfile(input: unknown): Promise<{ error?: string; name?: string }> {
  const viewer = await requireCustomer();
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase
    .from("users")
    .update({ name: parsed.data.name })
    .eq("id", viewer.userId);
  if (error) return { error: "Nothing was saved. Try again in a minute." };
  // The name is in the sidebar and the greeting.
  revalidatePath("/", "layout");
  return { name: parsed.data.name };
}
