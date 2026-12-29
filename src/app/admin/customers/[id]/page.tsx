import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/page";
import { StatusMark } from "@/components/status-mark";
import { getCompany, getCompanyContacts, listStatusEvents } from "@/lib/companies/queries";
import { dayOf, formatDay } from "@/lib/dates";
import { EMPLOYEE_RANGES, type EmployeeRange } from "@/lib/domain";
import { requireAdmin } from "@/lib/permissions";
import { ACCOUNT_STATUSES, type AccountStatus } from "@/lib/ui/statuses";
import { isWebLink } from "@/lib/validation/company";
import { BlockButton } from "../block-button";
import { Billing } from "./billing";
import { areaText, specialtyText } from "../text";

export const metadata: Metadata = { title: "Customer" };

const when = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  dateStyle: "medium",
  timeStyle: "short",
});

export default async function CustomerPage({
  params,
  searchParams,
}: PageProps<"/admin/customers/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const company = z.uuid().safeParse(id).success ? await getCompany(id) : null;
  if (!company) notFound();
  const [contacts, events] = await Promise.all([
    getCompanyContacts(company.id),
    listStatusEvents(company.id),
  ]);
  const { done } = await searchParams;
  const blocked = company.blocked_at !== null;
  // A message stays in the address, so it shows only while it is still true.
  const notice =
    done === "blocked" && blocked
      ? "Company blocked."
      : done === "blocked-billing" && blocked
        ? "Company blocked. Its billing could not be stopped: use Refresh from Stripe."
        : done === "unblocked" && !blocked
        ? "Company unblocked."
        : null;

  const facts: [string, React.ReactNode][] = [
    ["Contact", contacts.map((c) => [c.name, c.email].filter(Boolean).join(", ")).join("; ")],
    [
      "Website",
      company.website && isWebLink(company.website) ? (
        <a
          href={company.website}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex items-center gap-1.5 text-primary underline underline-offset-2 phone:min-h-11"
        >
          <span className="wrap-anywhere">{company.website}</span>
          <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ) : (
        company.website
      ),
    ],
    ["Phone", company.phone],
    [
      "Employees",
      // Anything stored before there were ranges is shown as it is.
      EMPLOYEE_RANGES[company.employee_range as EmployeeRange] ?? company.employee_range,
    ],
    ["Service areas", areaText(company)],
    ["Specialties", specialtyText(company)],
    ["Signed up", formatDay(dayOf(new Date(company.created_at)))],
  ];

  return (
    <div className="max-w-3xl">
      <Link
        href="/admin/customers"
        className="mb-3 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground phone:min-h-11"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Customers
      </Link>
      <PageHeader
        title={company.name}
        action={<BlockButton companyId={company.id} name={company.name} blocked={blocked} />}
      >
        <StatusMark status={ACCOUNT_STATUSES[company.account_status as AccountStatus]} />
      </PageHeader>
      {notice ? (
        <p role="status" className="mb-4 rounded-md border bg-surface px-3 py-2">
          {notice}
        </p>
      ) : null}

      <section aria-labelledby="company">
        <h2 id="company" className="mb-2 text-section font-semibold">
          Company
        </h2>
        <dl className="grid gap-3 rounded-lg border p-4">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="wrap-anywhere">{value || "Not given"}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Billing companyId={company.id} />

      <section aria-labelledby="history" className="mt-6">
        <h2 id="history" className="mb-2 text-section font-semibold">
          Block history
        </h2>
        {events.length ? (
          <ul className="divide-y rounded-lg border">
            {events.map((event) => (
              <li key={event.id} className="px-3 py-2">
                <p className="font-medium">{event.blocked ? "Blocked" : "Unblocked"}</p>
                <p className="wrap-anywhere">{event.reason}</p>
                <p className="text-xs wrap-anywhere text-muted-foreground">
                  {event.actor_email}, {when.format(new Date(event.at))}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">This company has never been blocked.</p>
        )}
      </section>
    </div>
  );
}
