"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { getViewer, requireViewer } from "@/lib/permissions";
import { homePathFor } from "@/lib/permissions/routes";
import { createClient } from "@/lib/supabase/server";
import {
  accountSetupSchema,
  confirmSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from "@/lib/validation/auth";

/**
 * The auth service already ends other sessions when a password changes; asking
 * again costs one request and does not depend on that behaviour.
 */
async function endOtherSessions(supabase: Awaited<ReturnType<typeof createClient>>): Promise<void> {
  const { error } = await supabase.auth.signOut({ scope: "others" });
  if (error) console.error("Could not end other sessions", error.code);
}

/** `ok` means the form is done and should show its success message. */
export type ActionResult = { ok: true } | { ok: false; error: string };

const INVALID: ActionResult = { ok: false, error: "Check the form and try again." };
const FAILED: ActionResult = { ok: false, error: "Something went wrong. Try again in a minute." };

export async function signIn(input: unknown): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return INVALID;

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (error.code === "email_not_confirmed") {
      return { ok: false, error: "Confirm your email first. Check your inbox for the link." };
    }
    if (error.code === "invalid_credentials") {
      return { ok: false, error: "That email and password don't match." };
    }
    return FAILED;
  }

  const viewer = await getViewer();
  redirect(viewer ? homePathFor(viewer.role) : "/login");
}

export async function signUp(input: unknown): Promise<ActionResult> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return INVALID;

  const supabase = await createClient();
  // Supabase answers the same way for a new and an existing address.
  const { error } = await supabase.auth.signUp({
    email: parsed.data.email,
    // Never usable: the database erases it when the address is confirmed.
    password: randomBytes(32).toString("base64url"),
  });
  if (error) return FAILED;
  return { ok: true };
}

/** The owner of a confirmed address chooses a password and names their company. */
export async function setUpAccount(input: unknown): Promise<ActionResult> {
  const viewer = await requireViewer();
  if (viewer.role !== "incomplete") redirect(homePathFor(viewer.role));
  const parsed = accountSetupSchema.safeParse(input);
  if (!parsed.success) return INVALID;

  const { fullName, companyName, password } = parsed.data;
  const supabase = await createClient();
  const changed = await supabase.auth.updateUser({ password });
  // "same_password" means an earlier attempt already saved it.
  if (changed.error && changed.error.code !== "same_password") {
    if (changed.error.code === "weak_password") return { ok: false, error: "Choose a stronger password." };
    if (changed.error.code === "reauthentication_needed") {
      return { ok: false, error: "For your security, log out and use “Forgot password” to continue." };
    }
    return FAILED;
  }

  const created = await supabase.rpc("create_my_company", {
    p_full_name: fullName,
    p_company_name: companyName,
  });
  // 23505: a second submit arrived after the company was made.
  if (created.error && created.error.code !== "23505") return FAILED;

  await endOtherSessions(supabase);
  redirect("/onboarding");
}

export async function requestPasswordReset(input: unknown): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return INVALID;

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email);
  // The answer never says whether the address has an account.
  if (error && error.status !== 429) console.error("Password reset request failed", error.code);
  return { ok: true };
}

export async function updatePassword(input: unknown): Promise<ActionResult> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) return INVALID;

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password") {
      return { ok: false, error: "Choose a password you haven't used here." };
    }
    if (error.code === "reauthentication_needed") {
      return { ok: false, error: "For your security, request a new reset link and try again." };
    }
    return FAILED;
  }

  await endOtherSessions(supabase);
  const viewer = await getViewer();
  redirect(viewer ? homePathFor(viewer.role) : "/login");
}

/** Runs on a button press, so email scanners that open links cannot use up the token. */
export async function confirmToken(formData: FormData): Promise<void> {
  const parsed = confirmSchema.safeParse({
    tokenHash: formData.get("tokenHash"),
    type: formData.get("type"),
  });
  if (!parsed.success) redirect("/auth/confirm?failed=1");

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({
    token_hash: parsed.data.tokenHash,
    type: parsed.data.type,
  });
  if (error) redirect("/auth/confirm?failed=1");

  if (parsed.data.type === "recovery") redirect("/reset-password");
  const viewer = await getViewer();
  redirect(viewer ? homePathFor(viewer.role) : "/login");
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  // "local" ends this session only, not the user's other devices.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
