import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "../forms";

export const metadata: Metadata = { title: "Create an account" };

export default function RegisterPage() {
  return (
    <>
      <h1 className="mb-4 text-title font-semibold">Create an account</h1>
      <p className="mb-4 text-muted-foreground">
        We&apos;ll email you a link.
      </p>
      <RegisterForm />
      <p className="mt-4">
        Already have an account?{" "}
        <Link href="/login" className="inline-flex items-center text-primary hover:underline phone:min-h-11 phone:min-w-11">
          Sign in
        </Link>
      </p>
    </>
  );
}
