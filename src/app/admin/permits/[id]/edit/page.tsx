import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/page";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { dayOf } from "@/lib/dates";
import { requireAdmin } from "@/lib/permissions";
import { getPermit, listPermitFormOptions } from "@/lib/permits/queries";
import type { PermitInput } from "@/lib/validation/permit";
import { correctPermit, updatePermit } from "../../actions";
import { PermitForm } from "../../permit-form";

export const metadata: Metadata = { title: "Edit permit" };

export default async function EditPermitPage({ params }: PageProps<"/admin/permits/[id]/edit">) {
  await requireAdmin();
  const { id } = await params;
  const permit = z.uuid().safeParse(id).success ? await getPermit(id) : null;
  if (!permit) notFound();
  const back = `/admin/permits/${permit.id}`;

  if (permit.removed_at) {
    return (
      <EmptyState
        title="This permit was removed"
        action={
          <Button asChild variant="outline">
            <Link href={back}>Back to the permit</Link>
          </Button>
        }
      >
        A removed permit stays as it was.
      </EmptyState>
    );
  }

  // Once research has started, a change is a correction and needs a reason.
  const correcting = permit.research_status !== "new";
  const options = await listPermitFormOptions();
  return (
    <>
      <PageHeader title={correcting ? "Correct permit" : "Edit permit"}>
        {permit.display_status === "incorrect"
          ? "This lead is marked incorrect, and a correction doesn't change that. The change is recorded with your name, the time and your reason."
          : permit.display_status === "qualified"
          ? "This lead is qualified. If the correction undoes something it relied on, it goes back to In research. The change is recorded with your name, the time and your reason."
          : correcting
            ? "Research has started. The old and new values are recorded with your name, the time and your reason."
            : "Changes are recorded with your name and the time."}
      </PageHeader>
      <PermitForm
        {...options}
        today={dayOf(new Date())}
        needsReason={correcting}
        save={
          correcting
            ? correctPermit.bind(null, permit.id, permit.updated_at)
            : updatePermit.bind(null, permit.id, permit.updated_at)
        }
        submitLabel={correcting ? "Save correction" : "Save changes"}
        cancelHref={back}
        initial={{
          permitNumber: permit.permit_number,
          issuingAuthorityId: permit.issuing_authority_id,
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
