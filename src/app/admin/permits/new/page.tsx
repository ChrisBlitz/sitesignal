import type { Metadata } from "next";
import { PageHeader } from "@/components/page";
import { dayOf } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { listPermitFormOptions } from "@/lib/permits/queries";
import { addPermit } from "../actions";
import { PermitForm } from "../permit-form";

export const metadata: Metadata = { title: "Add permit" };

export default async function NewPermitPage() {
  await requireAdmin();
  const options = await listPermitFormOptions();
  return (
    <>
      <PageHeader title="Add permit">Enter it as it appears on the public record.</PageHeader>
      <PermitForm
        {...options}
        today={dayOf(new Date())}
        save={addPermit}
        submitLabel="Add permit"
        cancelHref="/admin/permits"
      />
    </>
  );
}
