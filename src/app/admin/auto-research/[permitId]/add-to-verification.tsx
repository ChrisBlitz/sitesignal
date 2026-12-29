"use client";

import { queuePermits } from "@/app/admin/verification/actions";
import { ActionButton } from "../buttons";

export function AddToVerification({ number }: { number: string }) {
  return (
    <ActionButton
      action={() => queuePermits({ numbers: number })}
      label="Add to verification list"
      busyLabel="Adding…"
    />
  );
}
