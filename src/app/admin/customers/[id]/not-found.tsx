import Link from "next/link";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <EmptyState
      title="Company not found"
      action={
        <Button asChild variant="outline">
          <Link href="/admin/customers">Back to customers</Link>
        </Button>
      }
    >
      It may have been removed, or the address is wrong.
    </EmptyState>
  );
}
