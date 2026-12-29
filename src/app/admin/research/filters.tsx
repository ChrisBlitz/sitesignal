"use client";

import { useRef } from "react";
import Form from "next/form";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { SHOW_OPTIONS, type QueueFilters } from "@/lib/permits/opportunity";

/** A plain GET form, so the view lives in the address and works with back and reload. */
export function QueueFiltersForm({ filters }: { filters: QueueFilters }) {
  const form = useRef<HTMLFormElement>(null);
  const submit = () => form.current?.requestSubmit();

  return (
    // Remounted when the address changes, so the choices always match it.
    <Form
      key={`${filters.show}-${filters.sort}`}
      ref={form}
      action="/admin/research"
      replace
      className="mb-4 flex flex-wrap gap-2"
    >
      <NativeSelect name="show" aria-label="Class" defaultValue={filters.show} onChange={submit} className="phone:w-full">
        <NativeSelectOption value="">All but excluded</NativeSelectOption>
        {Object.entries(SHOW_OPTIONS).map(([value, label]) => (
          <NativeSelectOption key={value} value={value}>
            {label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect name="sort" aria-label="Sort by" defaultValue={filters.sort} onChange={submit} className="phone:w-full">
        <NativeSelectOption value="score">Most promising first</NativeSelectOption>
        <NativeSelectOption value="date">Newest issue date first</NativeSelectOption>
      </NativeSelect>
    </Form>
  );
}
