import { describe, expect, it } from "vitest";
import { contactKey, contactStatus, isFreeMail, queueOrder, type Source, type StatusInput } from "@/lib/contacts/status";
import { contactSchema, flagSchema } from "@/lib/validation/contact-research";

const TODAY = "2026-06-30";
const source = (over: Partial<Source> = {}): Source => ({
  kind: "business_website",
  names_location: false,
  states_title: false,
  observed_on: "2026-06-01",
  checked_address: "a",
  current_address: "a",
  ...over,
});
const status = (over: Partial<StatusInput> = {}) =>
  contactStatus({
    kind: "phone",
    flag: "none",
    sources: [source()],
    severalLocations: false,
    onLead: null,
    today: TODAY,
    ...over,
  }).status;

describe("what a contact is worth", () => {
  it("is discovered until a credible source or two kinds support it", () => {
    expect(status({ sources: [source({ kind: "other_public_source" })] })).toBe("discovered");
    expect(status({ sources: [source({ kind: "permit_record" })] })).toBe("discovered");
    expect(status()).toBe("supported");
    expect(status({ sources: [source({ kind: "other_public_source" }), source({ kind: "phone_call" })] })).toBe(
      "supported",
    );
  });

  it("is never verified by a website, however many", () => {
    expect(status({ sources: [source(), source({ kind: "public_registry" })] })).not.toBe("verified");
  });

  it("needs the location named where the business has several", () => {
    expect(status({ severalLocations: true })).toBe("discovered");
    expect(status({ severalLocations: true, sources: [source({ names_location: true })] })).toBe("supported");
  });

  it("is verified only from a lead, and a person never", () => {
    expect(status({ onLead: "verified" })).toBe("verified");
    expect(status({ kind: "person", onLead: "verified", sources: [source({ states_title: true })] })).toBe(
      "supported",
    );
    expect(status({ kind: "person" })).toBe("discovered");
  });

  it("puts a rejection above everything, and a doubt above verification", () => {
    expect(status({ flag: "rejected", onLead: "verified" })).toBe("rejected");
    expect(status({ flag: "do_not_contact", onLead: "verified" })).toBe("do_not_contact");
    expect(status({ flag: "needs_review", onLead: "verified" })).toBe("needs_review");
    expect(status({ onLead: "failed" })).toBe("needs_review");
    expect(status({ onLead: "verified", sources: [source({ observed_on: "2025-01-01" })] })).toBe("needs_review");
  });

  it("goes back to review when old, or when the address was corrected", () => {
    expect(status({ sources: [source({ observed_on: "2026-01-01" })] })).toBe("supported");
    expect(status({ sources: [source({ observed_on: "2025-12-31" })] })).toBe("needs_review");
    expect(status({ sources: [source({ checked_address: "b" })] })).toBe("needs_review");
    // A newer look settles it.
    expect(status({ sources: [source({ observed_on: "2025-01-01" }), source()] })).toBe("supported");
  });
});

describe("comparing values", () => {
  it("reads one number however it is written, and keeps extensions apart", () => {
    expect(contactKey("phone", "+1 (703) 555-0101")).toBe(contactKey("phone", "703.555.0101"));
    expect(contactKey("phone", "703-555-0101 ext. 4")).not.toBe(contactKey("phone", "703-555-0101"));
    expect(contactKey("email", " Front@Desk.Example ")).toBe("front@desk.example");
  });

  it("flags free mail", () => {
    expect(isFreeMail("someone@gmail.com")).toBe(true);
    expect(isFreeMail("front@quill.example")).toBe(false);
  });
});

describe("the contact queue", () => {
  const item = (id: string, confirmedAt: string, research: Parameters<typeof queueOrder>[0][number]["research"]) => ({
    id,
    confirmedAt,
    research,
    hasContacts: id !== "emptied",
  });
  it("lists the never searched first, then what is due, and leaves the rest out", () => {
    const rows = [
      item("due", "2026-01-01", { status: "nothing_found", last_searched_on: "2026-01-01", recheck_on: "2026-04-01" }),
      item("later", "2026-01-01", { status: "nothing_found", last_searched_on: "2026-06-01", recheck_on: "2026-09-01" }),
      item("new", "2026-06-02", null),
      item("older", "2026-06-01", null),
      item("found", "2026-01-01", { status: "found", last_searched_on: "2026-06-01", recheck_on: null }),
      item("emptied", "2026-01-01", { status: "found", last_searched_on: "2026-06-10", recheck_on: null }),
      item("old", "2026-01-01", { status: "found", last_searched_on: "2025-06-01", recheck_on: null }),
    ];
    expect(queueOrder(rows, TODAY).map((r) => r.id)).toEqual(["older", "new", "old", "due", "emptied"]);
  });
});

describe("what an admin may send", () => {
  const base = { kind: "phone", value: "703-555-0101", role: "other", sourceKind: "business_website", observedOn: TODAY };
  it("needs a real value and a link for a web source", () => {
    expect(contactSchema.safeParse({ ...base, sourceUrl: "https://example.com" }).success).toBe(true);
    expect(contactSchema.safeParse({ ...base, sourceUrl: "" }).success).toBe(false);
    expect(contactSchema.safeParse({ ...base, value: "555", sourceUrl: "https://example.com" }).success).toBe(false);
    expect(contactSchema.safeParse({ ...base, sourceUrl: "javascript:alert(1)" }).success).toBe(false);
  });
  it("needs a reason to flag or restore", () => {
    expect(flagSchema.safeParse({ flag: "none", reason: " " }).success).toBe(false);
  });
});
