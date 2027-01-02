"use client";

import { usePathname } from "next/navigation";

/** The small label above a page title, worked out from the address. */
export function Eyebrow() {
  const [first, second] = usePathname().split("/").filter(Boolean);
  const label =
    first === "admin"
      ? `Admin / ${(second ?? "overview").replaceAll("-", " ")}`
      : first === "onboarding"
        ? "Customer access"
        : "Customer workspace";
  return (
    <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.13em] text-primary print:hidden">{label}</p>
  );
}
