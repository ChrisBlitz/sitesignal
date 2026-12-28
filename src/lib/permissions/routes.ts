export type Role = "admin" | "customer" | "incomplete";

export function homePathFor(role: Role): string {
  if (role === "admin") return "/admin";
  if (role === "customer") return "/dashboard";
  return "/account-setup";
}

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/leads",
  "/reports",
  "/settings",
  "/billing",
  "/account",
  "/admin",
  "/account-setup",
  "/onboarding",
  "/no-access",
  "/reset-password",
];

/** Pages that need a session. The pages themselves still check the role. */
export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function initialsFor(name: string, fallback: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1 ? `${words[0][0]}${words[words.length - 1][0]}` : (words[0] ?? fallback).slice(0, 2);
  return letters.toUpperCase();
}
