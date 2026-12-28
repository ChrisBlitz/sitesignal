"use client";

import { useEffect, useRef } from "react";
import Form from "next/form";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { RESEARCH_STATUSES } from "@/lib/ui/statuses";
import type { PermitFilters } from "@/lib/validation/permit";

/** A plain GET form, so filters live in the address and work with back and reload. */
export function Filters({
  filters,
  counties,
}: {
  filters: PermitFilters;
  counties: { id: string; name: string }[];
}) {
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Follow the address when it changes from outside, without overwriting typing.
  useEffect(() => {
    for (const name of ["q", "county", "status"] as const) {
      const field = form.current?.elements.namedItem(name) as HTMLInputElement | null;
      if (field && field !== document.activeElement) field.value = filters[name];
    }
  }, [filters]);

  const submit = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => form.current?.requestSubmit(), delay);
  };

  return (
    <Form
      ref={form}
      action="/admin/permits"
      replace
      role="search"
      className="mb-4 flex flex-wrap gap-2"
      onSubmit={() => clearTimeout(timer.current)}
    >
      <div className="relative w-[308px] phone:w-full">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          name="q"
          aria-label="Search number or address"
          placeholder="Search number or address"
          defaultValue={filters.q}
          onChange={() => submit(300)}
          className="pl-9"
        />
      </div>
      <NativeSelect
        name="county"
        aria-label="County"
        defaultValue={filters.county}
        onChange={() => submit(0)}
        className="phone:w-full"
      >
        <NativeSelectOption value="">All counties</NativeSelectOption>
        {counties.map((county) => (
          <NativeSelectOption key={county.id} value={county.id}>
            {county.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect
        name="status"
        aria-label="Research status"
        defaultValue={filters.status}
        onChange={() => submit(0)}
        className="phone:w-full"
      >
        <NativeSelectOption value="">All research statuses</NativeSelectOption>
        {Object.entries(RESEARCH_STATUSES).map(([value, status]) => (
          <NativeSelectOption key={value} value={value}>
            {status.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Form>
  );
}
