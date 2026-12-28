import { z } from "zod";

const schema = z.object({
  url: z.url({ protocol: /^https?$/ }),
  publishableKey: z.string().min(1),
});

/** Read lazily so a build does not need database settings. */
export function supabaseEnv() {
  const result = schema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  if (!result.success) {
    throw new Error(
      "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local",
    );
  }
  return result.data;
}
