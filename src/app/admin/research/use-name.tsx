"use client";

import { createContext, useContext } from "react";
import { Button } from "@/components/ui/button";

/** Provided by the research form, so a candidate's name can be put into it. */
export const UseBusinessName = createContext<((name: string) => void) | null>(null);

/** Fills in the name only. Address, contacts and evidence are still confirmed by hand. */
export function UseNameButton({ name }: { name: string }) {
  const use = useContext(UseBusinessName);
  if (!use) return null;
  return (
    <Button type="button" variant="outline" aria-label={`Use this name: ${name}`} onClick={() => use(name)}>
      Use this name
    </Button>
  );
}
