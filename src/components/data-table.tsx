import type { ReactNode } from "react";
import { cn } from "cn";

export interface Column<Row> {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  align?: "right";
  /** Extra classes for the heading and cells, such as hiding a column on tablets. */
  className?: string;
}

/**
 * A table that turns into cards on phones. The first column becomes the card
 * title on its own line and the rest wrap underneath, so long names never
 * overlap. Roles are explicit because changing `display` can drop them.
 */
export function DataTable<Row>({
  label,
  columns,
  rows,
  rowKey,
}: {
  label: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
}) {
  return (
    <div className="rounded-lg border">
      <table role="table" aria-label={label} className="w-full border-collapse text-left phone:block">
        <thead role="rowgroup" className="bg-surface phone:sr-only">
          <tr role="row">
            {columns.map((column) => (
              <th
                key={column.key}
                role="columnheader"
                scope="col"
                className={cn(
                  "h-8 px-3 text-xs font-normal text-muted-on-tint",
                  column.align === "right" && "text-right",
                  column.className,
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="phone:block">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              role="row"
              className="border-t phone:flex phone:flex-wrap phone:items-center phone:gap-x-4 phone:gap-y-1 phone:p-4 phone:first:border-t-0"
            >
              {columns.map((column, index) => (
                <td
                  key={column.key}
                  role="cell"
                  className={cn(
                    "px-3 py-2 align-middle phone:p-0",
                    column.align === "right" && "text-right",
                    index === 0
                      ? "font-medium phone:basis-full phone:text-section"
                      : "phone:text-muted-foreground",
                    column.className,
                  )}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
