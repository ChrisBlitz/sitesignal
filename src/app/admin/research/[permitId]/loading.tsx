import { TableSkeleton } from "@/components/states";

/** Its own placeholder, so moving between permits in the queue shows progress. */
export default function Loading() {
  return <TableSkeleton label="Loading research" />;
}
