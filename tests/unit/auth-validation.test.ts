import { describe, expect, it } from "vitest";
import { registerSchema, resetPasswordSchema } from "@/lib/validation/auth";

const valid = {
  fullName: "Dana Whitlock",
  companyName: "Potomac Ridge Cleaning",
  email: " Dana@Example.COM ",
  password: "long-enough-1",
};

describe("registerSchema", () => {
  it("tidies the email address", () => {
    expect(registerSchema.parse(valid).email).toBe("dana@example.com");
  });

  it.each([
    ["a blank company", { companyName: "   " }],
    ["a blank name", { fullName: "" }],
    ["a bad email", { email: "nope" }],
    ["a short password", { password: "short" }],
  ])("rejects %s", (_label, change) => {
    expect(registerSchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });

  it("drops anything it did not ask for, such as a role", () => {
    expect(registerSchema.parse({ ...valid, role: "admin" })).not.toHaveProperty("role");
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
