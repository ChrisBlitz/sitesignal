import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { dayOf, formatDay } from "@/lib/dates";
import { listDisputes } from "@/lib/matching/disputes";
import { requireAdmin } from "@/lib/permissions";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/ui/statuses";
import { DecideButtons } from "./decide-buttons";

export const metadata: Metadata = { title: "Disputes" };

type Row = Awaited<ReturnType<typeof listDisputes>>["open"][number];

const day = (instant: string) => formatDay(dayOf(new Date(instant)));

function Dispute({ dispute }: { dispute: Row }) {
  const { sent } = dispute;
  return (
    <li className="grid gap-2 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="min-w-0 font-semibold wrap-anywhere">{sent.businessName}</h3>
        <StatusMark status={LEAD_STATUSES[(dispute.status ?? "not_contacted") as LeadStatus]} />
      </div>
      <p className="text-xs text-muted-foreground wrap-anywhere">
        {dispute.company}. Sent {day(dispute.sentAt)}, reported {day(dispute.opened_at)}.
      </p>
      <p className="wrap-anywhere">{dispute.reason}</p>
      <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-md bg-surface p-3 text-xs phone:grid-cols-1">
        {[
          ["Permit", `${sent.permitNumber}, ${sent.address}, ${sent.city}`],
          ["Ask for", sent.askForTitle],
          ["Contacts sent", sent.contacts.map((c) => c.value).join(", ")],
          ["Reason sent", sent.reason],
        ].map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-on-tint">{label}</dt>
            <dd className="wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      {dispute.incorrect ? (
        <p className="text-destructive">This lead is now marked incorrect for everyone.</p>
      ) : null}
      {dispute.outcome ? (
        <p className="wrap-anywhere">
          <strong>{dispute.outcome === "confirmed" ? "Confirmed" : "Rejected"}</strong>{" "}
          {day(dispute.decided_at!)} by {dispute.decided_by_email}: {dispute.message}
        </p>
      ) : (
        <DecideButtons id={dispute.id} business={sent.businessName} company={dispute.company} />
      )}
      {dispute.permitId ? (
        <Link
          href={`/admin/research/${dispute.permitId}`}
          className="justify-self-start text-primary underline underline-offset-2 phone:inline-flex phone:min-h-11 phone:items-center"
        >
          Open the research
        </Link>
      ) : null}
    </li>
  );
}

export default async function DisputesPage() {
  await requireAdmin();
  const { open, decided } = await listDisputes();
  return (
    <div className="max-w-3xl">
      <PageHeader title="Disputes">
        <span role="status">
          {open.length} open {open.length === 1 ? "dispute" : "disputes"}
        </span>
      </PageHeader>
      {open.length ? (
        <>
        <h2 className="sr-only">Open disputes</h2>
        <ul aria-label="Open disputes" className="divide-y rounded-lg border">
          {open.map((dispute) => (
            <Dispute key={dispute.id} dispute={dispute} />
          ))}
        </ul>
        </>
      ) : (
        <EmptyState title="Nothing to review">
          A dispute appears here when a company reports a lead.
        </EmptyState>
      )}
      {decided.length ? (
        <section aria-labelledby="decided" className="mt-8">
          <h2 id="decided" className="mb-2 text-section font-semibold">
            Recently decided
          </h2>
          <ul aria-label="Recently decided" className="divide-y rounded-lg border">
            {decided.map((dispute) => (
              <Dispute key={dispute.id} dispute={dispute} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
