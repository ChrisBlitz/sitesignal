import { describe, expect, it } from "vitest";
import { sentLeadSchema } from "../../src/lib/customer-leads/sent-lead";
import { periodContaining } from "../../src/lib/billing/periods";
import { dueReport } from "../../src/lib/reports/due";
import { DISCLAIMER, renderReportEmail } from "../../src/lib/reports/email";

const at = (day: string) => new Date(`${day}T17:00:00Z`);
const due = (reportsSent: number, today: string, deliveredLeads = 0, anchorDate = "2026-03-10") =>
  dueReport({ period: periodContaining(anchorDate, at(today)), reportsSent, deliveredLeads }, at(today));

describe("which report is due", () => {
  it("is report 1 on day 14, then report 2 two days before the end", () => {
    expect(due(0, "2026-03-10")).toMatchObject({ number: 1, due: "2026-03-23", overdue: false });
    expect(due(1, "2026-03-24")).toMatchObject({ number: 2, due: "2026-04-07", overdue: false });
  });

  it("is overdue from the day after it was due", () => {
    expect(due(0, "2026-03-23")!.overdue).toBe(false);
    expect(due(0, "2026-03-24")!.overdue).toBe(true);
  });

  it("stays inside a short month", () => {
    expect(due(1, "2027-02-02", 0, "2027-01-31")).toMatchObject({ due: "2027-02-25" });
  });

  it("offers a top-up only while short of six after both", () => {
    expect(due(2, "2026-04-08", 5)).toMatchObject({ number: "top-up", due: "2026-04-09" });
    expect(due(2, "2026-04-08", 6)).toBeNull();
    expect(due(3, "2026-04-08", 0)).toBeNull();
  });

  it("is nothing before the first period starts", () => {
    expect(due(0, "2026-03-09")).toBeNull();
  });
});

const lead = (over: object = {}) =>
  sentLeadSchema.parse({
    businessName: "Stonebridge Urgent Care",
    businessType: "medical_office",
    permitNumber: "SMP-1",
    authority: "Loudoun County",
    address: "1 Main St",
    city: "Ashburn",
    county: "Loudoun",
    state: "VA",
    projectType: "tenant_improvement",
    issueDate: "2026-12-22",
    reason: "Exam rooms need nightly cleaning.",
    evidenceSource: "phone_call",
    evidenceDetail: "The manager gave weekend hours.",
    askForTitle: "Clinic manager",
    contacts: [{ type: "phone", value: "703-555-0100", checkedAt: "2026-12-23T15:00:00Z" }],
    details: {
      squareFootage: { value: "4,800 sq ft", source: "permit" },
      openingWindow: { value: "March 2027", source: "estimate" },
    },
    ...over,
  });

describe("the report email", () => {
  const email = renderReportEmail({ recipientName: "Dana Owner", intro: null, leads: [lead()] });

  it("carries what a cleaner needs, in both versions", () => {
    expect(email.subject).toBe("1 new cleaning lead in Loudoun County");
    for (const body of [email.html, email.text]) {
      for (const value of [
        "Hi Dana,",
        "Stonebridge Urgent Care",
        "Exam rooms need nightly cleaning.",
        "Clinic manager",
        "703-555-0100",
        "1 Main St, Ashburn, VA",
        "SMP-1, Loudoun County",
        "Tenant improvement",
      ]) {
        expect(body).toContain(value);
      }
    }
    expect(email.text).toContain(DISCLAIMER);
    expect(email.text).toContain("Phone: 703-555-0100 (verified Dec 23, 2026)");
  });

  it("never presents an estimate as fact", () => {
    expect(email.text).toContain("4,800 sq ft (from the permit)");
    expect(email.text).toContain("March 2027 (estimate)");
  });

  it("treats everything typed as text, never as markup", () => {
    const hostile = renderReportEmail({
      recipientName: "<img>",
      intro: "Hello <script>alert(1)</script>",
      leads: [lead({ businessName: 'A & "B" <b>', contacts: [{ type: "email", value: 'x"@y.example' }] })],
    });
    expect(hostile.html).not.toMatch(/<script|<img|<b>/);
    expect(hostile.html).toContain("A &amp; &quot;B&quot; &lt;b&gt;");
    expect(hostile.html).toContain('href="mailto:x&quot;@y.example"');
  });

  it("puts the introduction before the leads", () => {
    const { text } = renderReportEmail({ recipientName: "", intro: "A good week.", leads: [lead()] });
    expect(text.startsWith("Hi,\n\nA good week.\n\nHere is 1 prospect")).toBe(true);
  });
});
