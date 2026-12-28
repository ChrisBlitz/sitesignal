import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/permissions";
import { homePathFor } from "@/lib/permissions/routes";
import { LoginForm } from "../forms";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  const viewer = await getViewer();
  if (viewer) redirect(homePathFor(viewer.role));

  return (
    <>
      <h1 className="mb-4 text-title font-semibold">Sign in</h1>
      <LoginForm />
      <p className="mt-4 flex flex-wrap justify-between gap-2">
        <Link href="/forgot-password" className="inline-flex items-center text-primary hover:underline phone:min-h-11">
          Forgot your password?
        </Link>
        <Link href="/register" className="inline-flex items-center text-primary hover:underline phone:min-h-11">
          Create an account
        </Link>
      </p>
    </>
  );
}
