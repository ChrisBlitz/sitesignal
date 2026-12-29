import Link from "next/link";
import { Button } from "@/components/ui/button";

export function Pager({ path, page, pages }: { path: string; page: number; pages: number }) {
  if (pages <= 1) return null;
  const join = path.includes("?") ? "&" : "?";
  const href = (to: number) => (to > 1 ? `${path}${join}page=${to}` : path);
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3">
      {page > 1 ? (
        <Button asChild variant="outline">
          <Link href={href(page - 1)}>Previous</Link>
        </Button>
      ) : (
        <span />
      )}
      <span className="text-muted-foreground">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Button asChild variant="outline">
          <Link href={href(page + 1)}>Next</Link>
        </Button>
      ) : (
        <span />
      )}
    </nav>
  );
}
