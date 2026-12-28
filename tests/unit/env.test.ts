import { describe, expect, it } from "vitest";
import { parsePublicEnv } from "@/lib/env";

describe("parsePublicEnv", () => {
  it("falls back to the local address when the variable is missing or empty", () => {
    expect(parsePublicEnv({}).NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
    expect(parsePublicEnv({ NEXT_PUBLIC_APP_URL: "" }).NEXT_PUBLIC_APP_URL).toBe(
      "http://localhost:3000",
    );
  });

  it("accepts an https address", () => {
    const env = parsePublicEnv({ NEXT_PUBLIC_APP_URL: "https://app.example" });
    expect(env.NEXT_PUBLIC_APP_URL).toBe("https://app.example");
  });

  it("rejects values that are not web addresses", () => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_APP_URL: "not a url" })).toThrow();
    expect(() => parsePublicEnv({ NEXT_PUBLIC_APP_URL: "javascript:alert(1)" })).toThrow();
  });
});
