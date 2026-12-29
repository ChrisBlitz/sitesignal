import { describe, expect, it } from "vitest";
import { settleSchema } from "@/lib/validation/refund";
import { refundEmail } from "@/lib/stripe/refund-email";

describe("the refund email", () => {
  const email = refundEmail({
    refundRowId: "r",
    attempt: 1,
    amountCents: 9900,
    // Ends at 9:55 pm in New York, which is already the next day in UTC.
    startsAt: "2026-11-19T02:55:00Z",
    endsAt: "2026-12-19T02:55:00Z",
    email: "owner@test.example",
  });

  it("says how much, for which New York days, and when to expect it", () => {
    expect(email.subject).toBe("Your SiteSignal refund of $99.00");
    expect(email.text).toContain("between Nov 18, 2026 and Dec 17, 2026");
    expect(email.text).toContain("5 to 10 business days");
    expect(email.html).toContain("<p>Your leads stay in your account.</p>");
  });
});

describe("closing a refund by hand", () => {
  it("needs both a reason and a reference that can be read", () => {
    expect(settleSchema.safeParse({ note: "Paid by bank", reference: "B-1" }).success).toBe(true);
    for (const bad of [
      { note: "", reference: "B-1" },
      { note: "Paid", reference: "   " },
      { note: "\u200b", reference: "B-1" },
      { note: "x".repeat(501), reference: "B-1" },
    ]) {
      expect(settleSchema.safeParse(bad).success).toBe(false);
    }
  });
});
