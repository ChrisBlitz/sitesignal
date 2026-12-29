import { describe, expect, it } from "vitest";
import { duplicatePairs, nameKey, type Business } from "@/lib/identity/duplicates";
import { applicantHint, namesInDescription } from "@/lib/identity/suggest";
import { addressKey, supportLevel } from "@/lib/identity/support";
import { candidateSchema, decisionSchema, describeSchema, evidenceSchema } from "@/lib/validation/identity";

// Every name here is made up.
describe("names in a permit description", () => {
  it("finds a name with a legal ending, a trade name, and one after 'for'", () => {
    expect(namesInDescription("Interior fit out for Quillfeather Dental, PLLC")).toEqual([
      expect.stringContaining("Quillfeather Dental"),
    ]);
    expect(namesInDescription("Tenant fit up, DBA Bramblewick Studio")[0]).toContain("Bramblewick Studio");
  });

  it("finds nothing in ordinary work descriptions", () => {
    for (const text of ["", "Interior alteration of existing office space", "NEW TENANT FIT OUT FOR SUITE 200"]) {
      expect(namesInDescription(text)).toEqual([]);
    }
  });
});

describe("what the applicant is likely to be", () => {
  it("never says occupant", () => {
    expect(applicantHint("Oakum Construction LLC", 1).role).toBe("applicant_contractor");
    expect(applicantHint("Quillfeather Dental", 3).role).toBe("applicant_contractor");
    expect(applicantHint("Quillfeather Dental", 1).role).toBe("unknown");
  });
});

describe("support for an identity", () => {
  const here = addressKey("100 Larkspur Way Suite 5", "Ashburn");
  const item = (over: Partial<Parameters<typeof supportLevel>[0][number]> = {}) => ({
    kind: "business_website",
    names_address: true,
    names_unit: true,
    checked_address: here,
    ...over,
  });

  it("gives nothing for the permit's own words", () => {
    expect(supportLevel([item({ kind: "permit_record" })], here, true)).toBe("none");
  });

  it("is weak without the address, and without the unit", () => {
    expect(supportLevel([item({ names_address: false, names_unit: false })], here, true)).toBe("weak");
    expect(supportLevel([item({ names_unit: false })], here, true)).toBe("weak");
  });

  it("is supported by the unit, by two kinds of source, or where there is no unit", () => {
    expect(supportLevel([item()], here, true)).toBe("supported");
    expect(supportLevel([item({ names_unit: false }), item({ kind: "phone_call", names_unit: false })], here, true)).toBe(
      "supported",
    );
    expect(supportLevel([item({ names_unit: false })], here, false)).toBe("supported");
  });

  it("stops counting when the address has changed", () => {
    expect(supportLevel([item({ checked_address: "somewhere else" })], here, false)).not.toBe("supported");
  });
});

const business = (id: string, name: string, over: Partial<Business> = {}): Business => ({
  id,
  name,
  legal_name: "",
  other_names: [],
  domain: "",
  merged_into_id: null,
  ...over,
});

describe("possible duplicates", () => {
  it("compares names as the lead duplicate rule does", () => {
    expect(nameKey("Quillfeather Dental, P.L.L.C.")).toBe(nameKey("quillfeather dental"));
    expect(nameKey("Bramble & Wick Inc")).toBe("bramble and wick");
  });

  it("calls the same website or the same name at one location likely", () => {
    const [pair] = duplicatePairs(
      [business("1", "Quillfeather", { domain: "quill.example" }), business("2", "QF Smiles", { domain: "quill.example" })],
      [],
      [],
    );
    expect(pair.strength).toBe("likely");
    const [same] = duplicatePairs([business("1", "Quillfeather LLC"), business("2", "Quillfeather")], [["1", "2"]], []);
    expect(same.strength).toBe("likely");
  });

  it("only calls the same name in two places possible", () => {
    const [pair] = duplicatePairs([business("1", "Quillfeather"), business("2", "Quillfeather Inc")], [], []);
    expect(pair.strength).toBe("possible");
  });

  it("doesn't suggest different names, similar names, or a shared social media site", () => {
    const social = { domain: "facebook.com" };
    expect(duplicatePairs([business("1", "Quillfeather", social), business("2", "Bramblewick", social)], [["1", "2"]], [])).toEqual([]);
    expect(duplicatePairs([business("1", "Quillfeather Dental"), business("2", "Quillfeather Dentistry")], [], [])).toEqual([]);
  });

  it("doesn't suggest a pair already decided", () => {
    const two = [business("1", "Quillfeather"), business("2", "Quillfeather")];
    expect(duplicatePairs(two, [], [["2", "1"]])).toEqual([]);
    expect(duplicatePairs([two[0], { ...two[1], merged_into_id: "1" }], [], [])).toEqual([]);
  });
});

describe("what an admin may send", () => {
  it("needs a name for a new business only", () => {
    expect(candidateSchema.safeParse({ name: "", role: "unknown" }).success).toBe(false);
    expect(
      candidateSchema.safeParse({ businessId: "4f9c2f6e-8f0d-4a53-9d2b-1b2c3d4e5f60", name: "", role: "unknown" }).success,
    ).toBe(true);
  });

  it("needs a link for a web source", () => {
    const web = { kind: "business_website", statement: "Lists the address", observedOn: "2026-02-01" };
    expect(evidenceSchema.safeParse({ ...web, sourceUrl: "" }).success).toBe(false);
    expect(evidenceSchema.safeParse({ ...web, sourceUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(evidenceSchema.parse({ ...web, sourceUrl: "https://example.com", namesAddress: "on" }).namesAddress).toBe(true);
  });

  it("needs a reason to reject", () => {
    expect(decisionSchema.safeParse({ status: "rejected", role: "unknown", note: " " }).success).toBe(false);
  });

  it("reads trade names one per line", () => {
    expect(describeSchema.parse({ legalName: "", otherNames: "One\n\n Two ", website: "" }).otherNames).toEqual(["One", "Two"]);
  });
});
