import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { confirmSchema } from "@/lib/validation/auth";
import { confirmToken } from "../../actions";

export const metadata: Metadata = { title: "Confirm", referrer: "no-referrer" };

export default async function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  const { token_hash: tokenHash, type, failed } = await searchParams;
  const parsed = confirmSchema.safeParse({ tokenHash, type });

  if (failed || !parsed.success) {
    return (
      <>
        <h1 className="mb-2 text-title font-semibold">That link didn&apos;t work</h1>
        <p className="mb-4 text-muted-foreground">It may have expired or been used already.</p>
        <p className="flex flex-wrap gap-4">
          <Link href="/forgot-password" className="inline-flex items-center text-primary hover:underline phone:min-h-11">
            Get a new link
          </Link>
          <Link href="/login" className="inline-flex items-center text-primary hover:underline phone:min-h-11 phone:min-w-11">
            Sign in
          </Link>
        </p>
      </>
    );
  }

  const recovery = parsed.data.type === "recovery";
  return (
    <>
      <h1 className="mb-4 text-title font-semibold">
        {recovery ? "Reset your password" : "Confirm your email"}
      </h1>
      <form action={confirmToken} className="grid">
        <input type="hidden" name="tokenHash" value={parsed.data.tokenHash} />
        <input type="hidden" name="type" value={parsed.data.type} />
        <Button type="submit">{recovery ? "Continue" : "Confirm my email"}</Button>
      </form>
    </>
  );
}
