import { describe, expect, it } from "vitest";
import { accountListings } from "@/lib/enrichment/county-accounts";
import { gradePermit, type Listing, type Match, type ResearchPermit } from "@/lib/enrichment/grade";
import { checkSite, contactsIn, isPrivateAddress, publicUrl, robotsAllows, statesAddress, type Send } from "@/lib/enrichment/website";
import { tasksFrom, type TaskInput } from "@/lib/operations/tasks";
import { problemsFrom } from "@/lib/operations/watchdog";
import { assessOccupancy } from "@/lib/research/occupancy";
import { suggestionFor } from "@/lib/research/suggest";
import { approvalBlockers } from "@/lib/review/auto-approval";
import type { ReviewLead } from "@/lib/review/standing";
import { BLANK_DRAFT, fillSuggestion } from "@/lib/validation/lead";
import { disputeSchema } from "@/lib/validation/outreach";

// Every business, address and number here is made up.
describe("reading a business's own website", () => {
  it.each(["http://127.0.0.1/", "http://[::1]/", "http://localhost/", "http://printer.local/", "ftp://example.com/", "http://user:pass@example.com/", "http://example.com:8080/", "nonsense"])(
    "refuses %s",
    (value) => expect(publicUrl(value)).toBeNull(),
  );

  it("knows private network addresses, however written", () => {
    for (const ip of ["10.0.0.1", "192.168.1.1", "169.254.169.254", "172.20.0.1", "::1", "fd00::1", "::ffff:127.0.0.1", "0.0.0.0"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    expect(isPrivateAddress("93.184.216.34")).toBe(false);
  });

  it("obeys robots.txt, our group first, longest rule winning", () => {
    const robots = "User-agent: *\nDisallow: /private\nAllow: /private/open\n";
    expect(robotsAllows(robots, "/")).toBe(true);
    expect(robotsAllows(robots, "/private/x")).toBe(false);
    expect(robotsAllows(robots, "/private/open")).toBe(true);
    expect(robotsAllows("User-agent: research-client\nDisallow: /\n\nUser-agent: *\nDisallow:", "/")).toBe(false);
  });

  it("takes only marked phone and email links", () => {
    expect(contactsIn('<a href="tel:+1-703-555-0100">Call</a> <a href="mailto:Desk@Example.com?subject=x">Mail</a> 703-555-0199')).toEqual({
      phones: ["703-555-0100"],
      emails: ["desk@example.com"],
    });
  });

  it("tells a stated suite from a stated building and from nothing", () => {
    const at = (html: string) => statesAddress(html, "44 Sample Plz Unit: 200", "Ashburn");
    expect(at("<p>44 Sample Plaza, Suite 200, Ashburn VA 20147</p>")).toBe("suite");
    expect(at("<p>44 Sample Plaza, Ashburn VA</p>")).toBe("building");
    expect(at("<p>44 Sample Plaza, Suite 300, Ashburn VA</p>")).toBeNull();
    expect(at("<p>99 Other Road, Ashburn</p>")).toBeNull();
  });

  const site = (pages: Record<string, string>): Send => async (url) =>
    url.pathname in pages ? new Response(pages[url.pathname]) : new Response("", { status: 404 });
  const target = { name: "Invented Dental", website: "https://invented.example.com/", street: "44 Sample Plz Unit: 200", city: "Ashburn", zip: "20147", served: "medical" as const };

  it("lists the business only where its site states the address", async () => {
    const listing = await checkSite(target, "2026-01-02", site({
      "/": '<a href="/contact">Contact</a>',
      "/contact": '44 Sample Plaza Suite 200 Ashburn <a href="tel:7035550100">x</a>',
    }));
    expect(listing).toMatchObject({ provider: "website", street: target.street, phone: "703-555-0100", updatedOn: null });
    expect(await checkSite(target, "2026-01-02", site({ "/": "Welcome" }))).toBeNull();
  });

  it("reads nothing robots.txt closes, or a site whose robots.txt errors", async () => {
    const closed = site({ "/robots.txt": "User-agent: *\nDisallow: /", "/": "44 Sample Plaza Suite 200" });
    expect(await checkSite(target, "2026-01-02", closed)).toBeNull();
    expect(await checkSite(target, "2026-01-02", async () => new Response("", { status: 500 }))).toBeNull();
  });

  it("does not follow a redirect to a private address", async () => {
    const get: Send = async (url) =>
      url.pathname === "/robots.txt" ? new Response("", { status: 404 }) : new Response("", { status: 302, headers: { location: "http://127.0.0.1/" } });
    await expect(checkSite(target, "2026-01-02", get)).rejects.toThrow("not public");
  });
});

const permit = { description: "Interior alteration", address: "1 Sample Plz Ste 10", city: "Ashburn", zip: "20147" } as ResearchPermit;
const listing = (over: Partial<Listing>): Listing => ({
  provider: "overture", origin: "directory", license: "test", recordId: "r", release: "2026-10-01", retrievedOn: "2026-10-01",
  name: "Lantern Dental", street: "1 Sample Plz Ste 10", city: "Ashburn", zip: "20147", category: "dentist", served: "medical",
  phone: "", website: "", email: "", updatedOn: "2026-09-01", ...over,
});
const county = (name: string) => accountListings([{ legalName: "LANTERN HOLDINGS LLC", tradeName: name, address: "1 SAMPLE PLZ STE 10", city: "ASHBURN", zip: "20147" }], [], { release: "2026-10-02", retrievedOn: "2026-10-02" });
const matchOf = (listings: Listing[]) => gradePermit(permit, listings, "2026-10-05").matches[0];

describe("the county's trade and legal names", () => {
  it("are one business, and either matches a directory", () => {
    const result = gradePermit(permit, [listing({ name: "Lantern Holdings LLC", recordId: "o" }), ...county("Lantern Smiles")], "2026-10-05");
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].countyAccount).toBe(true);
  });
});

describe("occupancy", () => {
  it("is stronger the more independent evidence there is at the suite", () => {
    expect(assessOccupancy("B", matchOf([listing({})])).status).toBe("unknown");
    expect(assessOccupancy("B", matchOf(county("Lantern Dental"))).status).toBe("likely");
    expect(assessOccupancy("B", matchOf([listing({}), ...county("Lantern Dental")])).status).toBe("strong");
  });

  it("is not claimed from the building, an old listing or a conflict", () => {
    expect(assessOccupancy("B", matchOf([listing({ street: "1 Sample Plz" })])).status).toBe("unknown");
    expect(assessOccupancy("B", matchOf([listing({ updatedOn: "2020-01-01" })])).status).toBe("outdated");
    expect(assessOccupancy("C", matchOf([listing({})])).status).toBe("conflicting");
    expect(assessOccupancy("D", undefined).status).toBe("unknown");
  });
});

describe("filling the lead form from research", () => {
  const facts = { number: "P-1", address: "1 Sample Plz Ste 10", city: "Ashburn", projectType: "tenant_improvement" as const, issueDate: "2026-09-01", description: "Fit out" };
  const suggest = (matches: Match[], served = "medical" as const) =>
    suggestionFor(facts, { grade: "B", served, businessName: matches[0]?.name ?? "", matches })!;

  it("states only what the records hold", () => {
    const s = suggest([matchOf([listing({ phone: "7035550100" }), ...county("Lantern Dental")])]);
    expect(s).toMatchObject({ businessType: "dental_office", askForTitle: "Practice manager", phone: "7035550100", cautions: [] });
    expect(s.reason).toContain("not a known need");
    expect(s.evidenceDetail).toContain("Permit P-1");
    expect(suggest([matchOf([listing({})])]).cautions).toContain("It is not established that the business is there now.");
    expect(suggestionFor(facts, { grade: "D", served: "unknown", businessName: "", matches: [] })).toBeNull();
  });

  it("confirms and verifies nothing, and keeps what was typed", () => {
    const s = suggest([matchOf([listing({ phone: "7035550100" })])]);
    const filled = fillSuggestion({ ...BLANK_DRAFT, askForTitle: "Office lead" }, s);
    expect(filled).toMatchObject({ businessName: "Lantern Dental", askForTitle: "Office lead", addressConfirmation: "none", evidenceConfirmation: "none" });
    expect(filled.contacts.phone).toMatchObject({ value: "7035550100", state: "not_researched" });
    const other = { ...BLANK_DRAFT, businessName: "Someone Else" };
    expect(fillSuggestion(other, s)).toBe(other);
  });
});

describe("the proposed automatic approval, which is not in force", () => {
  const lead = (over: Partial<ReviewLead> = {}) =>
    ({ qualifiedAt: null, missing: [], duplicate: false, concerns: [], countyLive: true,
      facts: { contacts: [{ type: "phone", value: "x", state: "verified", at: "t", by: "a" }] }, ...over }) as unknown as ReviewLead;

  it("covers only a lead with nothing left to question", () => {
    expect(approvalBlockers(lead(), "strong")).toEqual([]);
  });

  it.each([
    [{ missing: ["contact"] }, "strong"],
    [{ duplicate: true }, "strong"],
    [{ countyLive: false }, "strong"],
    [{ concerns: [{ reviewedAt: null }] }, "strong"],
    [{ facts: { contacts: [{ state: "not_researched", at: null, by: null }] } }, "strong"],
    [{}, "unknown"],
    [{}, "conflicting"],
    [{}, null],
  ])("is refused for %j with occupancy %s", (over, occupancy) => {
    expect(approvalBlockers(lead(over as never), occupancy as never)).not.toEqual([]);
  });
});

describe("what is waiting for a person", () => {
  const none: TaskInput = {
    failedStages: [], pipelineLate: false, deliveryProblems: [], refundsDue: 0, billingFlags: 0, disputes: 0, matchConflicts: 0,
    countyChanges: 0, leadsToReview: 0, leadsToApprove: 0, leadsToMatch: 0, calls: 0, identityDecisions: 0, shortCustomers: 0,
  };

  it("is empty when nothing is", () => expect(tasksFrom(none)).toEqual([]));

  it("puts the urgent first", () => {
    const tasks = tasksFrom({ ...none, calls: 7, leadsToApprove: 1, refundsDue: 2 });
    expect(tasks.map((t) => [t.id, t.urgency])).toEqual([["refunds", "now"], ["approve", "soon"], ["calls", "later"]]);
  });
});

describe("the watchdog", () => {
  const now = new Date("2026-10-05T16:00:00Z");
  const run = (started: string, over = {}) => ({ trigger: "schedule", started_at: started, finished_at: started, steps: [{ stage: "collect", outcome: "ok" }], ...over });

  it("is quiet for a recent, clean run", () => {
    expect(problemsFrom({ runs: [run("2026-10-05T10:30:00Z")], unconfirmedSends: 0 }, now)).toEqual([]);
  });

  it("notices silence, a stuck run, a failed stage and held sends", () => {
    expect(problemsFrom({ runs: [], unconfirmedSends: 0 }, now)).toHaveLength(1);
    expect(problemsFrom({ runs: [run("2026-10-01T10:30:00Z")], unconfirmedSends: 0 }, now)[0]).toContain("day and a half");
    const bad = run("2026-10-05T10:30:00Z", { finished_at: null, steps: [{ stage: "collect", outcome: "failed" }] });
    expect(problemsFrom({ runs: [bad], unconfirmedSends: 2 }, now)).toHaveLength(3);
  });
});

describe("reporting a problem with a lead", () => {
  it("puts the kind of problem in the words the admin reads", () => {
    expect(disputeSchema.parse({ problem: "suite", reason: "It is 210" }).reason).toBe("Wrong suite: It is 210");
    expect(disputeSchema.parse({ reason: "Closed" }).reason).toBe("Closed");
  });
});
