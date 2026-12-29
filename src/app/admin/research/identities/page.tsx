import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page";
import { StatusMark } from "@/components/status-mark";
import { loadIdentityReview } from "@/lib/identity/load";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { IDENTITY_STATUSES, type IdentityStatus } from "@/lib/ui/statuses";
import { PairButtons, UndoMerge } from "../identity-buttons";

export const metadata: Metadata = { title: "Identity review" };

const link = "text-primary underline underline-offset-2 phone:inline-flex phone:min-h-11 phone:items-center";

export default async function IdentityReviewPage() {
  await requireAdmin();
  const { open, pairs, merged, overlaps } = await loadIdentityReview(await createClient());

  return (
    <>
      <Link
        href="/admin/research"
        className="mb-3 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground phone:min-h-11"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Lead research
      </Link>
      <PageHeader title="Identity review">
        <span role="status">
          {open.length} awaiting a decision, {pairs.length} possible {pairs.length === 1 ? "duplicate" : "duplicates"}
        </span>
      </PageHeader>

      <div className="grid max-w-3xl gap-6">
        {overlaps.length ? (
          <section aria-labelledby="overlaps">
            <h2 id="overlaps" className="mb-2 text-section font-semibold">
              Two leads at one location
            </h2>
            <ul className="divide-y rounded-lg border border-warning/40">
              {overlaps.map((row) => (
                <li key={`${row.first_permit} ${row.second_permit}`} className="p-4">
                  <Link href={`/admin/research/${row.first_permit}`} className={link}>
                    {row.first_name}
                  </Link>{" "}
                  and{" "}
                  <Link href={`/admin/research/${row.second_permit}`} className={link}>
                    {row.second_name}
                  </Link>{" "}
                  are recorded as one business. Check that only one of these leads should stand.
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="open">
          <h2 id="open" className="mb-2 text-section font-semibold">
            Awaiting a decision
          </h2>
          {open.length ? (
            <ul className="divide-y rounded-lg border">
              {open.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
                  <div className="min-w-0">
                    <Link href={`/admin/research/${row.permit.id}`} className={link}>
                      {row.business?.name}
                    </Link>
                    <p className="text-xs wrap-break-word text-muted-foreground">
                      {row.permit.address}, {row.permit.city}. {row.permit.permit_number}
                    </p>
                  </div>
                  <StatusMark status={IDENTITY_STATUSES[row.status as IdentityStatus]} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Nothing is waiting.</p>
          )}
        </section>

        <section aria-labelledby="pairs">
          <h2 id="pairs" className="mb-2 text-section font-semibold">
            Possible duplicates
          </h2>
          {pairs.length ? (
            <ul className="divide-y rounded-lg border">
              {pairs.map((pair) => (
                <li key={`${pair.first.id} ${pair.second.id}`} className="grid gap-2 p-4">
                  <p className="font-medium wrap-break-word">
                    {pair.first.name} and {pair.second.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {pair.strength === "likely" ? "Likely the same. " : "Possibly the same. "}
                    {pair.reason}.
                  </p>
                  <PairButtons first={pair.first} second={pair.second} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No two records look like the same business.</p>
          )}
        </section>

        {merged.length ? (
          <section aria-labelledby="merged">
            <h2 id="merged" className="mb-2 text-section font-semibold">
              Recorded as one
            </h2>
            <ul className="divide-y rounded-lg border">
              {merged.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
                  <p className="min-w-0 wrap-break-word">
                    {row.name} is the same business as {row.into}
                  </p>
                  <UndoMerge id={row.id} name={row.name} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}
