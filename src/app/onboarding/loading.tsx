import { TableSkeleton } from "@/components/states";

export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8">
      <TableSkeleton rows={4} label="Loading your company" />
    </main>
  );
}
