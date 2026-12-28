import type { ReactNode } from "react";
import { DataTable } from "@/components/data-table";
import { EvidenceMark, FactRow } from "@/components/evidence-mark";
import { FormField } from "@/components/form-field";
import { Logo } from "@/components/layout/logo";
import { GuaranteeMeter, SlotMeter } from "@/components/slot-meter";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { StatusMark } from "@/components/status-mark";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { LEAD_STATUSES, RESEARCH_STATUSES, type MarkStyle } from "@/lib/ui/statuses";
import { InteractionDemos } from "./demos";

const COLORS = [
  ["Deep navy", "#14243A", "bg-navy"],
  ["Dark navy", "#0D1929", "bg-navy-dark"],
  ["Muted teal", "#168C83", "bg-progress"],
  ["Action teal", "#117A72", "bg-primary"],
  ["Light teal", "#E7F4F1", "bg-tint"],
  ["Off-white", "#F7F8FA", "bg-surface"],
  ["Primary text", "#182230", "bg-foreground"],
  ["Secondary text", "#697586", "bg-muted-foreground"],
  ["Border", "#E4E8ED", "bg-border"],
  ["Success", "#21865B", "bg-success"],
  ["Warning", "#C58A32", "bg-warning"],
  ["Error", "#C65353", "bg-error"],
] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t py-6">
      <h2 className="mb-4 text-section font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignReference() {
  return (
    <main className="mx-auto w-full max-w-4xl px-8 py-8 phone:px-4">
      <Logo />
      <h1 className="mt-3 text-title font-semibold">Design system</h1>
      <p className="mb-6 text-muted-foreground">
        Solid lines mark what we know. Dashed lines mark estimates, open spots and gaps.
      </p>

      <Section title="Color">
        <ul className="grid grid-cols-6 gap-3 compact:grid-cols-4 phone:grid-cols-2">
          {COLORS.map(([name, hex, className]) => (
            <li key={name}>
              <span className={`block h-14 rounded-lg border ${className}`} />
              <span className="mt-1 block text-xs font-medium">{name}</span>
              <span className="block text-xs text-muted-foreground">{hex}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Typography: Geist">
        <div className="grid gap-2">
          <p className="text-title font-semibold">Page title</p>
          <p className="text-metric font-semibold">16</p>
          <p className="text-lead">Exam rooms need nightly medical-grade cleaning from opening day.</p>
          <p className="text-section font-semibold">Section label</p>
          <p>Body and tables</p>
          <p className="text-xs text-muted-foreground">Delivered Dec 22, 2026</p>
          <p className="font-mono text-xs">SMP-2026-1187</p>
        </div>
      </Section>

      <Section title="Evidence">
        <dl className="border-t">
          <FactRow label="Phone" value="703-555-0112" evidence={{ kind: "verified", on: "Dec 18" }} />
          <FactRow label="Permit number" value="SMP-2026-1187" evidence={{ kind: "permit" }} />
          <FactRow label="Opening window" value="February 2027" evidence={{ kind: "estimate" }} />
          <FactRow label="Email" evidence={{ kind: "not_found", searchedOn: "Dec 9" }} />
        </dl>
        <p className="mt-3">
          <EvidenceMark evidence={{ kind: "verified", on: "Dec 18", label: "Reviewed" }} />
        </p>
      </Section>

      <Section title="Slots">
        <div className="grid gap-3">
          <GuaranteeMeter delivered={8} />
          <SlotMeter filled={4} total={6} label="4 of 6 leads so far" size="lg" />
          <SlotMeter filled={2} total={3} label="Lead sent to 2 of 3 companies" size="md" />
        </div>
      </Section>

      <Section title="Lead statuses">
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          {Object.values<MarkStyle>(LEAD_STATUSES).map((status) => (
            <li key={status.label}>
              <StatusMark status={status} />
            </li>
          ))}
        </ul>
        <h3 className="mt-5 mb-2 text-xs text-muted-foreground">Research statuses</h3>
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          {Object.values<MarkStyle>(RESEARCH_STATUSES).map((status) => (
            <li key={status.label}>
              <StatusMark status={status} />
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-2">
          <Button>Send report</Button>
          <Button variant="outline">Save draft</Button>
          <Button disabled>Qualify lead</Button>
          <Button variant="outline" size="sm">
            Assign
          </Button>
          <Button variant="link">Clear filters</Button>
          <Button variant="danger">Mark not relevant</Button>
        </div>
        <div className="mt-4">
          <InteractionDemos
            title="Send this report to Potomac Ridge Cleaning?"
            description="4 leads will go to dana@potomacridge.example. You can't unsend it."
          />
        </div>
      </Section>

      <Section title="Form fields">
        <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
          <FormField id="company" label="Company name">
            <Input id="company" defaultValue="Potomac Ridge Cleaning" />
          </FormField>
          <FormField id="phone" label="Phone" error="Enter a 10-digit phone number.">
            <Input id="phone" defaultValue="703-555" aria-invalid aria-describedby="phone-message" />
          </FormField>
          <FormField id="employees" label="Employee count">
            <NativeSelect id="employees" className="w-full" defaultValue="6-15">
              <NativeSelectOption value="6-15">6 – 15</NativeSelectOption>
              <NativeSelectOption value="16-25">16 – 25</NativeSelectOption>
            </NativeSelect>
          </FormField>
          <FormField id="note" label="Notes" hint="Who you spoke to, what's next">
            <Textarea id="note" aria-describedby="note-message" />
          </FormField>
          <div className="flex min-h-11 items-center gap-2">
            <Checkbox id="specialty" defaultChecked />
            <Label htmlFor="specialty">General office cleaning</Label>
          </div>
          <RadioGroup defaultValue="interested" aria-label="Lead status">
            {(["contacted", "interested"] as const).map((value) => (
              <Label
                key={value}
                className="flex min-h-9 items-center gap-2 rounded-md px-2 has-data-checked:bg-tint phone:min-h-11"
              >
                <RadioGroupItem value={value} />
                <StatusMark status={LEAD_STATUSES[value]} />
              </Label>
            ))}
          </RadioGroup>
        </div>
        <p className="mt-3">
          <StatusMark status={{ label: "Changes saved", shape: "solid", tone: "success" }} />
        </p>
      </Section>

      <Section title="Loading, error and empty">
        <div className="grid gap-4">
          <TableSkeleton rows={3} label="Loading leads" />
          <ErrorState
            title="We couldn't load your leads"
            action={<Button variant="outline">Try again</Button>}
          >
            Your notes and statuses are safe.
          </ErrorState>
          <EmptyState
            title="No leads match these filters"
            action={<Button variant="outline">Clear filters</Button>}
          >
            Try a different status or business type, or clear the filters.
          </EmptyState>
          <DataTable
            label="Long names"
            rowKey={(row) => row.name}
            rows={[{ name: "Wrenfield Orthodontics and Family Dental Partners of Purcellville" }]}
            columns={[
              { key: "name", header: "Business", cell: (row) => row.name },
              { key: "type", header: "Type", cell: () => "Dental office" },
            ]}
          />
        </div>
      </Section>
    </main>
  );
}
