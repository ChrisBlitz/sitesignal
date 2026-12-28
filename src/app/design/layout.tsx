import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isDesignReferenceEnabled } from "@/lib/design-reference";

export const metadata: Metadata = {
  title: "Design reference",
  robots: { index: false, follow: false },
};

export default function DesignReferenceLayout({ children }: LayoutProps<"/design">) {
  if (!isDesignReferenceEnabled(process.env)) notFound();
  return children;
}
