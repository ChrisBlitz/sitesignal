"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { AuthForm } from "@/components/auth-form";
import {
  accountSetupSchema,
  forgotPasswordSchema,
  loginSchema,
  MIN_PASSWORD_LENGTH,
  registerSchema,
  resetPasswordSchema,
  type AccountSetupInput,
  type ForgotPasswordInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
} from "@/lib/validation/auth";
import { requestPasswordReset, setUpAccount, signIn, signUp, updatePassword } from "./actions";

const passwordHint = `At least ${MIN_PASSWORD_LENGTH} characters.`;

export function LoginForm() {
  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  return (
    <AuthForm
      form={form}
      action={signIn}
      submitLabel="Sign in"
      fields={[
        { name: "email", label: "Email", type: "email", autoComplete: "email" },
        { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
      ]}
    />
  );
}

export function RegisterForm() {
  const form = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { email: "" },
  });
  return (
    <AuthForm
      form={form}
      action={signUp}
      submitLabel="Create account"
      success="Check your email for a link to confirm your address. If you already have an account, sign in instead."
      fields={[{ name: "email", label: "Email", type: "email", autoComplete: "email" }]}
    />
  );
}

export function AccountSetupForm() {
  const form = useForm<AccountSetupInput>({
    resolver: zodResolver(accountSetupSchema),
    defaultValues: { fullName: "", companyName: "", password: "", confirmPassword: "" },
  });
  return (
    <AuthForm
      form={form}
      action={setUpAccount}
      submitLabel="Finish setup"
      fields={[
        { name: "fullName", label: "Your name", autoComplete: "name" },
        { name: "companyName", label: "Company name", autoComplete: "organization" },
        {
          name: "password",
          label: "Password",
          type: "password",
          autoComplete: "new-password",
          hint: passwordHint,
        },
        {
          name: "confirmPassword",
          label: "Repeat the password",
          type: "password",
          autoComplete: "new-password",
        },
      ]}
    />
  );
}

export function ForgotPasswordForm() {
  const form = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });
  return (
    <AuthForm
      form={form}
      action={requestPasswordReset}
      submitLabel="Send reset link"
      success="If that address has an account, a reset link is on its way."
      fields={[{ name: "email", label: "Email", type: "email", autoComplete: "email" }]}
    />
  );
}

export function ResetPasswordForm() {
  const form = useForm<ResetPasswordInput>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });
  return (
    <AuthForm
      form={form}
      action={updatePassword}
      submitLabel="Save new password"
      fields={[
        {
          name: "password",
          label: "New password",
          type: "password",
          autoComplete: "new-password",
          hint: passwordHint,
        },
        {
          name: "confirmPassword",
          label: "Repeat the password",
          type: "password",
          autoComplete: "new-password",
        },
      ]}
    />
  );
}
