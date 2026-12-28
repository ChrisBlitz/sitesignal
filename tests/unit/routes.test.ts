import { describe, expect, it } from "vitest";
import { homePathFor, initialsFor, isProtectedPath } from "@/lib/permissions/routes";

describe("role routing", () => {
  it("sends each kind of account to its own area", () => {
    expect(homePathFor("admin")).toBe("/admin");
    expect(homePathFor("customer")).toBe("/dashboard");
    expect(homePathFor("incomplete")).toBe("/account-setup");
  });

  it.each(["/admin", "/admin/permits", "/dashboard", "/leads/123", "/account", "/reset-password"])(
    "requires a session for %s",
    (path) => expect(isProtectedPath(path)).toBe(true),
  );

  it.each(["/", "/login", "/register", "/forgot-password", "/auth/confirm", "/administrator"])(
    "leaves %s open",
    (path) => expect(isProtectedPath(path)).toBe(false),
  );

  it("builds initials from a name, or from the email when there is none", () => {
    expect(initialsFor("Dana Whitlock", "x@y.example")).toBe("DW");
    expect(initialsFor("Prince", "x@y.example")).toBe("PR");
    expect(initialsFor("  ", "sam@y.example")).toBe("SA");
  });
});
