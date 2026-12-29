import type { InputHTMLAttributes } from "react";
import { Upload } from "lucide-react";
import { cn } from "cn";

/**
 * A file field large enough to find. The real input covers the whole box, so a
 * click anywhere opens the picker, a dropped file lands, and the keyboard works.
 */
export function FileDrop({
  action,
  waiting,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className"> & {
  /** What the button-like part says. */
  action: string;
  /** Why nothing can be chosen yet. */
  waiting?: string;
}) {
  const why = input.disabled ? waiting : undefined;
  const whyId = why ? `${input.id}-waiting` : undefined;
  return (
    <div
      // A file dropped on a box that can't take it would otherwise open in the browser, leaving the page.
      onDragOver={
        input.disabled
          ? (event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "none";
            }
          : undefined
      }
      className={cn(
        "relative grid justify-items-center gap-2 rounded-lg border-2 border-dashed border-muted-foreground/60 px-4 py-8 text-center",
        "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring",
        input.disabled ? "bg-surface" : "hover:border-primary hover:bg-surface",
      )}
    >
      <Upload aria-hidden="true" className="size-6 text-muted-foreground" />
      <span
        aria-hidden="true"
        className={cn(
          "rounded-lg px-4 py-2 font-medium",
          input.disabled ? "border text-muted-on-tint" : "bg-primary text-primary-foreground",
        )}
      >
        {action}
      </span>
      <span id={whyId} aria-hidden={why ? undefined : "true"} className="text-xs text-muted-on-tint">
        {why ?? `Click here, or drag the ${input.multiple ? "files" : "file"} into this box`}
      </span>
      <input
        {...input}
        type="file"
        aria-describedby={[input["aria-describedby"], whyId].filter(Boolean).join(" ") || undefined}
        className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
    </div>
  );
}
