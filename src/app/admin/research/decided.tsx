import { EvidenceMark } from "@/components/evidence-mark";
import { Button } from "@/components/ui/button";
import { dayOf, formatDay } from "@/lib/dates";
import { BUSINESS_TYPES } from "@/lib/domain";
import type { getEarlyWatch, Research } from "@/lib/leads/queries";
import { CONTACT_TYPES, EVIDENCE_SOURCES } from "@/lib/validation/lead";
import {
  EarlyWatchButton,
  IncorrectButton,
  NotRelevantButton,
  ReopenButton,
} from "./decision-buttons";

const day = (instant: string) => formatDay(dayOf(new Date(instant)));

/** A permit that is Qualified, Early Watch or Not relevant: read it, or change the decision. */
export function Decided({
  permitId,
  status,
  research,
  waiting,
  reason,
}: {
  permitId: string;
  status: "qualified" | "early_watch" | "not_relevant";
  research: Research | null;
  waiting: Awaited<ReturnType<typeof getEarlyWatch>>;
  /** The reason given for the latest decision. */
  reason: string;
}) {
  const today = dayOf(new Date());
  const where = { permitId, seen: research?.version ?? null };
  const draft = research?.draft;
  const incorrect = research?.invalidated;

  const facts: [string, string][] = draft
    ? [
        ["Business", draft.businessName],
        ["Business type", draft.businessType ? BUSINESS_TYPES[draft.businessType] : ""],
        ["Who to ask for", draft.askForTitle],
        ...CONTACT_TYPES.map((type): [string, string] => {
          const contact = draft.contacts[type];
          const checked = research.checked.contacts[type];
          return [
            type === "phone" ? "Business phone" : "Business email",
            contact.value && contact.state === "verified" && checked
              ? `${contact.value} (verified ${day(checked)})`
              : contact.value,
          ];
        }),
        ["Why it may need cleaning", draft.reason],
        [
          "Evidence",
          draft.evidenceSource
            ? `${EVIDENCE_SOURCES[draft.evidenceSource]}: ${draft.evidenceDetail}`
            : "",
        ],
      ]
    : [];

  return (
    <>
      <section aria-labelledby="decision" className="rounded-lg border p-4">
        <h2 id="decision" className="text-section font-semibold">
          {status === "qualified"
            ? incorrect
              ? "Marked incorrect"
              : "Qualified"
            : status === "early_watch"
              ? "Early Watch"
              : "Not relevant"}
        </h2>
        {status === "qualified" ? (
          incorrect ? (
            <p className="wrap-anywhere">
              {day(incorrect.at)}. It no longer counts. {incorrect.reason}
            </p>
          ) : (
            <p>
              {research?.qualifiedAt ? `Qualified ${day(research.qualifiedAt)}. ` : null}
              It can&apos;t be edited unless you reopen it.
            </p>
          )
        ) : status === "early_watch" && waiting ? (
          <dl className="mt-1 grid gap-2">
            <div>
              <dt className="text-xs text-muted-foreground">Why it&apos;s waiting</dt>
              <dd className="wrap-anywhere">{waiting.waiting_reason}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Estimated opening</dt>
              <dd className="flex flex-wrap items-center gap-x-2 wrap-anywhere">
                {waiting.estimated_opening ? (
                  <>
                    {waiting.estimated_opening}
                    <EvidenceMark evidence={{ kind: "estimate" }} />
                  </>
                ) : (
                  "Not known"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Check again</dt>
              <dd>{formatDay(waiting.recheck_on)}</dd>
            </div>
          </dl>
        ) : (
          <p className="wrap-anywhere">{reason}</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {status === "qualified" && research && !incorrect ? (
            <IncorrectButton
              where={{ permitId, leadId: research.id, seen: research.version }}
              business={research.draft.businessName}
              trigger={<Button variant="outline">Mark incorrect</Button>}
            />
          ) : null}
          {status === "early_watch" ? (
            <EarlyWatchButton
              where={where}
              saved={waiting}
              today={today}
              trigger={<Button variant="outline">Change details</Button>}
            />
          ) : null}
          {status === "not_relevant" ? (
            <EarlyWatchButton
              where={where}
              today={today}
              trigger={<Button variant="outline">Move to Early Watch</Button>}
            />
          ) : null}
          <ReopenButton
            where={where}
            qualified={status === "qualified"}
            trigger={
              <Button variant="outline">
                {status === "qualified" ? "Reopen lead" : "Return to research"}
              </Button>
            }
          />
          {status === "early_watch" ? (
            <NotRelevantButton
              where={where}
              trigger={<Button variant="link" className="text-destructive">
                  Mark not relevant
                </Button>}
            />
          ) : null}
        </div>
      </section>

      {facts.length ? (
        <section aria-labelledby="lead-facts">
          <h2 id="lead-facts" className="mb-2 text-section font-semibold">
            Research
          </h2>
          <dl className="grid gap-3 rounded-lg border p-4">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="wrap-anywhere">{value || "Not found"}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {research && research.permits.length > 1 ? (
        <section aria-labelledby="lead-permits">
          <h2 id="lead-permits" className="mb-2 text-section font-semibold">
            Permits for this lead
          </h2>
          <ul className="divide-y rounded-lg border">
            {research.permits.map((permit) => (
              <li key={permit.id} className="px-3 py-2">
                <span className="font-mono wrap-break-word">{permit.permit_number}</span>
                {permit.id === research.mainPermitId ? (
                  <span className="ml-2 text-xs font-medium">Main permit</span>
                ) : null}
                <span className="block text-xs text-muted-foreground">
                  {permit.address}, {permit.city}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
