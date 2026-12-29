import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/page";
import { SERVED } from "@/lib/enrichment/category";
import { GRADES, PROVIDERS, type Match } from "@/lib/enrichment/grade";
import { loadFindings, VIEWS } from "@/lib/enrichment/report";
import { nameKey } from "@/lib/identity/duplicates";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { proposeMatch, savePublished } from "../actions";
import { ActionButton } from "../buttons";
import { AddToVerification } from "./add-to-verification";

export const metadata: Metadata = { title: "Research result" };

const link = "text-primary underline underline-offset-2 wrap-anywhere phone:inline-flex phone:min-h-11 phone:items-center";
const UNIT = { suite: "Same suite", building: "Same address, suite not compared", other_suite: "A different suite" } as const;

function Published({ label, values }: { label: string; values: string[] }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="wrap-anywhere">{values.length ? values.join(", ") : "None found"}</dd>
    </div>
  );
}

export default async function ResearchResultPage({ params }: PageProps<"/admin/auto-research/[permitId]">) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).permitId);
  if (!id.success) notFound();
  const [finding] = await loadFindings(await createClient(), new Date(), id.data);
  if (!finding) notFound();
  const isFound = (match: Match) => match.name === finding.businessName;

  return (
    <>
      <Link
        href={`/admin/auto-research?view=${finding.view}`}
        className="mb-3 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground phone:min-h-11"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Auto research
      </Link>
      <PageHeader title={`${finding.address}, ${finding.city}`}>
        <span className="font-mono">{finding.permitNumber}</span>
        <span>{VIEWS[finding.view]}</span>
        <span>Checked {finding.checkedAt.slice(0, 10)}</span>
      </PageHeader>

      <div className="grid max-w-3xl gap-6">
        <section aria-labelledby="result" className="rounded-lg border p-4">
          <h2 id="result" className="text-section font-semibold">
            {finding.grade ? `${GRADES[finding.grade]}: ` : "Research failed"}
            {finding.grade ? finding.businessName || "no single business" : ""}
          </h2>
          {finding.failure ? <p className="wrap-anywhere">{finding.failure}</p> : null}
          {finding.reasons.map((reason) => (
            <p key={reason}>{reason}</p>
          ))}
          <p className="mt-1 text-muted-foreground">
            Found in public listings. No person has confirmed the business, and no contact here is verified.
          </p>
          <div className="mt-3 flex flex-wrap items-start gap-2">
            <AddToVerification number={finding.permitNumber} />
            <Link href={`/admin/research/${finding.permitId}`} className={`${link} min-h-9 content-center`}>
              Open lead research
            </Link>
          </div>
        </section>

        <section aria-labelledby="listings">
          <h2 id="listings" className="mb-2 text-section font-semibold">
            Businesses listed at this address
          </h2>
          {finding.matches.length ? (
            <ul className="grid gap-3">
              {finding.matches.map((match, index) => (
                <li key={`${match.name} ${index}`} className="rounded-lg border p-4">
                  <h3 className="font-semibold wrap-anywhere">{match.name}</h3>
                  <p className="text-xs text-muted-foreground">
                    {UNIT[match.unitMatch]}. {SERVED[match.served]}.{match.namedByPermit ? " Named by the permit." : ""}
                    {match.stale ? " Listing not updated for over a year." : ""}
                  </p>
                  <dl className="mt-2 grid grid-cols-3 gap-3 phone:grid-cols-1">
                    <Published label="Published phone, not verified" values={match.phones} />
                    <Published label="Published email, not verified" values={match.emails} />
                    <div>
                      <dt className="text-xs text-muted-foreground">Listed website</dt>
                      <dd>
                        {match.websites.length
                          ? match.websites.map((url) => (
                              <a key={url} href={url} target="_blank" rel="noreferrer" className={link}>
                                {url}
                              </a>
                            ))
                          : "None found"}
                      </dd>
                    </div>
                  </dl>
                  <ul className="mt-2 divide-y border-t text-xs">
                    {match.sources.map((source) => (
                      <li key={`${source.provider} ${source.recordId}`} className="py-2 wrap-anywhere">
                        <a href={source.url} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
                          {PROVIDERS[source.provider]}
                        </a>
                        : “{source.listedName}”, {source.listedAddress}. States {source.facts.join(", ")}.
                        <span className="block text-muted-foreground">
                          Record {source.recordId}, from {source.origin} ({source.license}), release {source.release},
                          updated {source.updatedOn ?? "not stated"}, read {source.retrievedOn}.
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {isFound(match) && finding.candidateStatus === "confirmed" && (match.phones.length || match.emails.length) ? (
                      <ActionButton
                        action={savePublished.bind(null, finding.permitId, index)}
                        label="Record published contacts"
                        busyLabel="Recording…"
                        describe={match.name}
                      />
                    ) : null}
                    {finding.listed.includes(nameKey(match.name)) ? (
                      <p className="text-xs text-muted-foreground">Listed for this permit. Decide it under lead research.</p>
                    ) : !finding.confirmed ? (
                      <ActionButton
                        action={proposeMatch.bind(null, finding.permitId, index)}
                        label="List as a possible business"
                        busyLabel="Listing…"
                        describe={match.name}
                      />
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No public listing was found at this address.</p>
          )}
        </section>
      </div>
    </>
  );
}
