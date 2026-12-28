import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { dayOf } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { getPermit, listCounties } from "@/lib/permits/queries";
import type { PermitInput } from "@/lib/validation/permit";
import { updatePermit } from "../../actions";
import { PermitForm } from "../../permit-form";

export const metadata: Metadata = { title: "Edit permit" };

export default async function EditPermitPage({ params }: PageProps<"/admin/permits/[id]/edit">) {
  await requireAdmin();
  const { id } = await params;
  const permit = z.uuid().safeParse(id).success ? await getPermit(id) : null;
  if (!permit) notFound();
  const back = `/admin/permits/${permit.id}`;

  if (permit.research_status !== "new") {
    return (
      <EmptyState
        title="This permit can't be edited"
        action={
          <Button asChild variant="outline">
            <Link href={back}>Back to the permit</Link>
          </Button>
        }
      >
        Research on it has started, so the record stays as it is.
      </EmptyState>
    );
  }

  const counties = await listCounties();
  return (
    <>
      <PageHeader title="Edit permit">Changes are recorded with your name and the time.</PageHeader>
      <PermitForm
        counties={counties}
        today={dayOf(new Date())}
        save={updatePermit.bind(null, permit.id, permit.updated_at)}
        submitLabel="Save changes"
        cancelHref={back}
        initial={{
          permitNumber: permit.permit_number,
          issuingAuthority: permit.issuing_authority,
          address: permit.address,
          city: permit.city,
          countyId: permit.county_id,
          projectType: permit.project_type as PermitInput["projectType"],
          issueDate: permit.issue_date,
          applicant: permit.applicant,
          description: permit.description,
          sourceUrl: permit.source_url,
        }}
      />
    </>
  );
}
