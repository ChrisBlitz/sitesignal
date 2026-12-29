import { describe, expect, it } from "vitest";
import { chooseSample } from "../../scripts/verification-sample.mjs";

// Made-up permits.
const permit = (number: string, signal = "Medical or dental named", cls = "relevant", month = "2026-05") => ({
  number,
  class: cls,
  month,
  signals: [{ label: signal }],
});
const found = (identity: string, contact = false) => ({ identity, contact });

describe("the verification sample", () => {
  const permits = [
    permit("D", "Office use named"),
    permit("C"),
    permit("B"),
    permit("A"),
    permit("E", "Medical or dental named", "possible"),
    permit("F"),
  ];
  const research = {
    A: found("none"),
    B: found("identified"),
    C: found("identified", true),
    D: found("identified", true),
    E: found("identified", true),
  };
  const numbers = (size?: number) => chooseSample(permits, research, size).map((s: { permit: { number: string } }) => s.permit.number);

  it("takes researched, relevant permits, clearest first, and keeps the uncertain ones", () => {
    expect(numbers()).toEqual(["C", "D", "B", "A"]);
    expect(numbers(2)).toEqual(["C", "D"]);
  });

  it("doesn't depend on the order of the file", () => {
    expect(chooseSample(permits.toReversed(), research).map((s: { permit: { number: string } }) => s.permit.number)).toEqual(numbers());
  });
});
