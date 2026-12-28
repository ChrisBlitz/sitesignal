import Link from "next/link";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";

export default function ResearchNotFound() {
  return (
    <EmptyState
      title="Permit not found"
      action={
        <Button asChild variant="outline">
          <Link href="/admin/research">Back to lead research</Link>
        </Button>
      }
    >
      It may have been removed, or the address is wrong.
    </EmptyState>
  );
}
