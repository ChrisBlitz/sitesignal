import { cn } from "cn";
import { Check, Square } from "lucide-react";
import { SlotMeter } from "@/components/slot-meter";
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
      <SlotMeter filled={met} total={requirements.length} label={summary} />
      <ul className="mt-3 grid gap-2">
        {requirements.map((requirement) => {
          const Icon = requirement.met ? Check : Square;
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
