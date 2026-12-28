import { describe, expect, it } from "vitest";
import { accountSetupSchema, registerSchema, resetPasswordSchema } from "@/lib/validation/auth";

describe("registerSchema", () => {
  it("tidies the email address", () => {
    expect(registerSchema.parse({ email: " Dana@Example.COM " }).email).toBe("dana@example.com");
  });

  it("rejects a bad address", () => {
    expect(registerSchema.safeParse({ email: "nope" }).success).toBe(false);
  });

  it("takes nothing but the address before it is confirmed", () => {
    expect(
      registerSchema.parse({ email: "dana@example.com", password: "x", companyName: "y", role: "admin" }),
    ).toEqual({ email: "dana@example.com" });
  });
});

describe("accountSetupSchema", () => {
  const valid = {
    fullName: "Dana Whitlock",
    companyName: "Potomac Ridge Cleaning",
    password: "long-enough-1",
    confirmPassword: "long-enough-1",
  };

  it("accepts a complete form", () => {
    expect(accountSetupSchema.safeParse(valid).success).toBe(true);
  });

  it.each([
    ["a blank company", { companyName: "   " }],
    ["a blank name", { fullName: "" }],
    ["a short password", { password: "short", confirmPassword: "short" }],
    ["passwords that differ", { confirmPassword: "long-enough-2" }],
  ])("rejects %s", (_label, change) => {
    expect(accountSetupSchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });
});

describe("resetPasswordSchema", () => {
  it("needs both passwords to match", () => {
    const result = resetPasswordSchema.safeParse({
      password: "long-enough-1",
      confirmPassword: "long-enough-2",
    });
    expect(result.success).toBe(false);
  });
});
