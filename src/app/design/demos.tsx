"use client";

import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";

/** Sample wording is passed in by the server page so it never lands in a browser bundle. */
export function InteractionDemos({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <ConfirmDialog
        title={title}
        description={description}
        confirmLabel="Send report"
        cancelLabel="Keep editing"
        trigger={<Button variant="outline">Open confirmation</Button>}
      />
      <Button
        variant="outline"
        onClick={() => toast("Status saved", { action: { label: "Undo", onClick: () => {} } })}
      >
        Show saved message
      </Button>
      <Toaster />
    </div>
  );
}
