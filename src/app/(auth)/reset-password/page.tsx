import type { Metadata } from "next";
import { requireViewer } from "@/lib/permissions";
import { ResetPasswordForm } from "../forms";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage() {
  await requireViewer();
  return (
    <>
      <h1 className="mb-4 text-title font-semibold">Choose a new password</h1>
      <ResetPasswordForm />
    </>
  );
}
