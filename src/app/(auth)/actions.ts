"use server";

import { redirect } from "next/navigation";
import { getViewer } from "@/lib/permissions";
import { homePathFor } from "@/lib/permissions/routes";
import { createClient } from "@/lib/supabase/server";
import {
  confirmSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from "@/lib/validation/auth";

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

  const { email, password, fullName, companyName } = parsed.data;
  const supabase = await createClient();
  // Supabase answers the same way for a new and an existing address.
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName, company_name: companyName } },
  });
  if (error) {
    if (error.code === "weak_password") return { ok: false, error: "Choose a stronger password." };
    return FAILED;
  }
  return { ok: true };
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
