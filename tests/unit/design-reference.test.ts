import { describe, expect, it } from "vitest";
import { isDesignReferenceEnabled } from "@/lib/design-reference";

describe("isDesignReferenceEnabled", () => {
  it("is off in production by default", () => {
    expect(isDesignReferenceEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(
      isDesignReferenceEnabled({ NODE_ENV: "production", ENABLE_DESIGN_REFERENCE: "" }),
    ).toBe(false);
  });

  it("is on in development, or when a test run asks for it", () => {
    expect(isDesignReferenceEnabled({ NODE_ENV: "development" })).toBe(true);
    expect(
      isDesignReferenceEnabled({ NODE_ENV: "production", ENABLE_DESIGN_REFERENCE: "1" }),
    ).toBe(true);
  });
});
