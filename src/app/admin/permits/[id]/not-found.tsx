import Link from "next/link";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";

export default function PermitNotFound() {
  return (
    <EmptyState
      title="Permit not found"
      action={
        <Button asChild variant="outline">
          <Link href="/admin/permits">Back to permits</Link>
        </Button>
      }
    >
      It may have been removed, or the address is wrong.
    </EmptyState>
  );
}
