"use client";

import { useEffect, useRef } from "react";
import Form from "next/form";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { LeadFilters } from "@/lib/customer-leads/filters";
import { BUSINESS_TYPES, PROJECT_TYPES } from "@/lib/domain";
import { LEAD_STATUSES } from "@/lib/ui/statuses";

/** A plain GET form, so filters live in the address and work with back and reload. */
export function Filters({ filters, counties }: { filters: LeadFilters; counties: string[] }) {
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Follow the address when it changes from outside, without overwriting typing.
  useEffect(() => {
    for (const name of ["q", "county", "type", "project", "status"] as const) {
      const field = form.current?.elements.namedItem(name) as HTMLInputElement | null;
      if (field && field !== document.activeElement) field.value = filters[name];
    }
  }, [filters]);

  const submit = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => form.current?.requestSubmit(), delay);
  };

  const selects = [
    {
      name: "county",
      label: "County",
      all: "All counties",
      options: counties.map((name) => [name, name]),
    },
    {
      name: "type",
      label: "Business type",
      all: "All business types",
      options: Object.entries(BUSINESS_TYPES),
    },
    {
      name: "project",
      label: "Project type",
      all: "All project types",
      options: Object.entries(PROJECT_TYPES),
    },
    {
      name: "status",
      label: "Outreach status",
      all: "All statuses",
      options: Object.entries(LEAD_STATUSES).map(([value, status]) => [value, status.label]),
    },
  ] as const;

  return (
    <Form
      ref={form}
      action="/leads"
      replace
      role="search"
      className="mb-4 flex flex-wrap gap-2"
      onSubmit={() => clearTimeout(timer.current)}
    >
      <div className="relative w-[282px] phone:w-full">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          name="q"
          aria-label="Search business, city, permit or address"
          placeholder="Search business, city or permit"
          defaultValue={filters.q}
          onChange={() => submit(300)}
          className="pl-9"
        />
      </div>
      {selects.map((select) => (
        <NativeSelect
          key={select.name}
          name={select.name}
          aria-label={select.label}
          defaultValue={filters[select.name]}
          onChange={() => submit(0)}
          className="phone:w-full"
        >
          <NativeSelectOption value="">{select.all}</NativeSelectOption>
          {select.options.map(([value, label]) => (
            <NativeSelectOption key={value} value={value}>
              {label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ))}
    </Form>
  );
}
