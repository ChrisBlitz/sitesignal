import type { Metadata } from "next";
import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { PageHeader, StatStrip } from "@/components/page";
import { Pager } from "@/components/pager";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { SERVED } from "@/lib/enrichment/category";
import { GRADES, PROVIDERS, type Provider } from "@/lib/enrichment/grade";
import { loadFindings, loadRun, summarise, VIEWS, type View } from "@/lib/enrichment/report";
import { requireAdmin } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { researchAgain } from "./actions";
import { ActionButton } from "./buttons";

export const metadata: Metadata = { title: "Auto research" };

const SIZE = 25;
const HELP: Record<View, string> = {
  ready: "The permit names the business and a listing places it here. Verify these first.",
  check: "One business is listed at the suite, but the permit does not name it. It may be the previous tenant.",
  conflicts: "The sources disagree, or several businesses fit. A person has to decide.",
  unknown: "Nothing settles who is here. These are tried again when new listings are loaded.",
  not_served: "A business was found, of a kind SiteSignal does not serve.",
  confirmed: "An admin has already confirmed the business at this address.",
  failed: "Research did not finish. Run it again.",
};
const link = "text-primary underline underline-offset-2 phone:inline-flex phone:min-h-11 phone:items-center";

export default async function AutoResearchPage({ searchParams }: PageProps<"/admin/auto-research">) {
  await requireAdmin();
  const params = await searchParams;
  const supabase = await createClient();
  const [findings, { run, sources }] = await Promise.all([loadFindings(supabase, new Date()), loadRun(supabase)]);
  const view = typeof params.view === "string" && Object.hasOwn(VIEWS, params.view) ? (params.view as View) : "ready";
  const shown = findings.filter((f) => f.view === view);
  const pages = Math.max(1, Math.ceil(shown.length / SIZE));
  const page = Math.min(pages, Math.max(1, Number(params.page) || 1));
  const totals = summarise(findings);
  const errors = (run?.errors ?? []) as string[];

  return (
    <>
      <PageHeader
        title="Auto research"
        action={
          findings.length ? (
            <div className="flex flex-wrap items-start gap-2">
              <ActionButton action={researchAgain} label="Research again" busyLabel="Researching…" />
              <Button asChild variant="outline" className="phone:min-h-11">
                <a href="/admin/auto-research/export" download>
                  Export CSV
                </a>
              </Button>
            </div>
          ) : null
        }
      >
        Businesses found in public listings at permit addresses. Nothing here is confirmed or verified by a person.
      </PageHeader>

      {errors.length ? (
        <div role="alert" className="mb-4 rounded-md border border-error/30 bg-error-surface px-3 py-2">
          <p className="font-medium">A source was not loaded in the last run. Earlier listings are still used.</p>
          {errors.map((error) => (
            <p key={error} className="wrap-anywhere">
              {error}
            </p>
          ))}
        </div>
      ) : null}

      {findings.length ? (
        <>
          <section aria-label="Coverage by location" className="mb-6">
            <StatStrip
              stats={[
                { label: "Locations researched", value: totals.locations },
                { label: "A listing here", value: totals.withListing },
                { label: "Business matched", value: totals.matched },
                { label: "Served and worth checking", value: totals.relevant },
                { label: "With a published phone", value: totals.withPhone, note: "Not verified" },
              ]}
            />
          </section>

          <nav aria-label="Results" className="mb-2 flex flex-wrap gap-2">
            {(Object.keys(VIEWS) as View[]).map((key) => (
              <Link
                key={key}
                href={`/admin/auto-research?view=${key}`}
                aria-current={key === view ? "page" : undefined}
                className="inline-flex min-h-9 items-center rounded-lg border px-3 hover:bg-surface aria-[current=page]:border-primary aria-[current=page]:bg-surface aria-[current=page]:font-medium phone:min-h-11"
              >
                {VIEWS[key]} {findings.filter((f) => f.view === key).length}
              </Link>
            ))}
          </nav>
          <p className="mb-3 text-muted-foreground">{HELP[view]}</p>

          {shown.length ? (
            <DataTable
              label={`${VIEWS[view]}: permits`}
              rows={shown.slice((page - 1) * SIZE, page * SIZE)}
              rowKey={(row) => row.permitId}
              columns={[
                {
                  key: "permit",
                  header: "Permit and address",
                  cell: (row) => (
                    <div className="min-w-0">
                      <Link href={`/admin/auto-research/${row.permitId}`} className={`${link} wrap-anywhere`}>
                        {row.address}, {row.city}
                      </Link>
                      <p className="font-mono text-xs font-normal text-muted-foreground">{row.permitNumber}</p>
                    </div>
                  ),
                },
                {
                  key: "business",
                  header: "Business found",
                  cell: (row) => (
                    <div className="min-w-0">
                      <p className="wrap-anywhere">{row.businessName || "Unknown"}</p>
                      {row.businessName ? <p className="text-xs text-muted-foreground">{SERVED[row.served]}</p> : null}
                    </div>
                  ),
                },
                {
                  key: "phone",
                  header: "Published phone",
                  cell: (row) => (
                    <span className="whitespace-nowrap">
                      {row.matches.find((m) => m.name === row.businessName)?.phones[0] ?? "None found"}
                    </span>
                  ),
                },
                {
                  key: "why",
                  header: "Why",
                  cell: (row) => (
                    <div className="max-w-md text-xs">
                      {row.grade ? <p className="font-medium">{GRADES[row.grade]}</p> : null}
                      <p className="wrap-anywhere">{row.failure || row.reasons.join(" ")}</p>
                      {row.stale ? <p>Not checked for over 90 days.</p> : null}
                    </div>
                  ),
                },
              ]}
            />
          ) : (
            <EmptyState title="Nothing here">No permit has this result.</EmptyState>
          )}
          <Pager path={`/admin/auto-research?view=${view}`} page={page} pages={pages} />
        </>
      ) : (
        <EmptyState
          title="Nothing has been researched"
          action={
            <Button asChild variant="outline">
              <Link href="/admin/permits/import">Import permits</Link>
            </Button>
          }
        >
          Import the county reports, then run <code>pnpm research:run</code> in the project folder. It takes a few
          minutes and needs no other input.
        </EmptyState>
      )}

      <section aria-labelledby="sources" className="mt-8 border-t pt-4 text-xs text-muted-foreground">
        <h2 id="sources" className="mb-1 text-section font-semibold text-foreground">
          Sources
        </h2>
        {sources.map((source) => (
          <p key={source.id}>
            {PROVIDERS[source.provider as Provider]}: release {source.release}, read {source.loaded_at.slice(0, 10)},{" "}
            {source.record_count} listings kept of {source.raw_count} read. {source.license}.
          </p>
        ))}
        <p>
          Contains data from Overture Maps Foundation (overturemaps.org), including Meta, Microsoft and Foursquare
          contributions, from the CMS National Plan and Provider Enumeration System, and from Loudoun County’s
          published business accounts.
        </p>
        <p>To load newer listings, run <code>pnpm research:run</code>.</p>
      </section>
    </>
  );
}
