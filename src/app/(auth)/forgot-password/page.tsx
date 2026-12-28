import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "../forms";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="mb-4 text-title font-semibold">Reset your password</h1>
      <ForgotPasswordForm />
      <p className="mt-4">
        <Link href="/login" className="inline-flex items-center text-primary hover:underline phone:min-h-11">
          Back to sign in
        </Link>
      </p>
    </>
  );
}
