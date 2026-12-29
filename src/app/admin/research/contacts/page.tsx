import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page";
import { loadContactQueue } from "@/lib/contacts/load";
import { dayOf, formatDay } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Contact queue" };

const link = "text-primary underline underline-offset-2 phone:inline-flex phone:min-h-11 phone:items-center";

export default async function ContactQueuePage() {
  await requireAdmin();
  const queue = await loadContactQueue(await createClient());

  return (
    <>
      <Link
        href="/admin/research"
        className="mb-3 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground phone:min-h-11"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Lead research
      </Link>
      <PageHeader title="Contact queue">
        <span role="status">
          {queue.length} confirmed {queue.length === 1 ? "business" : "businesses"} to research
        </span>
      </PageHeader>
      {queue.length ? (
        <ul className="max-w-3xl divide-y rounded-lg border">
          {queue.map(({ rootId, name, place, research, confirmedAt }) => (
            <li key={rootId} className="p-4">
              <Link href={`/admin/research/${place.permit.id}#contacts`} className={link}>
                {name}
              </Link>
              <p className="text-xs wrap-break-word text-muted-foreground">
                {place.permit.address}, {place.permit.city}. {place.permit.permit_number}
              </p>
              <p className="text-xs">
                {research?.last_searched_on
                  ? `Searched ${formatDay(research.last_searched_on)}. Due again.`
                  : `Confirmed ${formatDay(dayOf(new Date(confirmedAt)))}. Not searched yet.`}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="max-w-3xl text-muted-foreground">
          Nothing to research. A business appears here once it is confirmed at an address.
        </p>
      )}
    </>
  );
}
