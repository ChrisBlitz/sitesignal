import { cn } from "cn";
import { Check, CircleDashed } from "lucide-react";
import type { Requirement } from "@/lib/validation/qualification";

export function Checklist({ requirements }: { requirements: Requirement[] }) {
  const met = requirements.filter((r) => r.met).length;
  const summary = `${met} of ${requirements.length} requirements met`;
  return (
    <>
      <h2 id="checklist" className="text-section font-semibold">
        Qualification checklist
      </h2>
      <p role="status" className="mt-0.5 mb-2 text-muted-foreground">
        {summary}
      </p>
      {/* One slot for each requirement, in the order listed. */}
      <span role="img" aria-label={summary} className="flex gap-1">
        {requirements.map((requirement) => (
          <span
            key={requirement.key}
            data-met={requirement.met}
            className={cn(
              "h-2.5 w-[15px] min-w-0 rounded-sm",
              requirement.met ? "bg-progress" : "border border-dashed border-muted-foreground/70",
            )}
          />
        ))}
      </span>
      <ul className="mt-3 grid gap-2">
        {requirements.map((requirement) => {
          const Icon = requirement.met ? Check : CircleDashed;
          return (
            <li key={requirement.key} className="flex gap-2">
              <Icon
                aria-hidden="true"
                className={cn(
                  "mt-0.5 size-4 shrink-0",
                  requirement.met ? "text-primary" : "text-muted-foreground",
                )}
              />
              <span>
                <span className={cn(requirement.met && "font-medium")}>{requirement.label}</span>
                <span className="sr-only">{requirement.met ? ", met" : ", open"}</span>
                {requirement.hint ? (
                  <span className="block text-xs text-muted-foreground">{requirement.hint}</span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
