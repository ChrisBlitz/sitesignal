"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"

/** Dark navy toast, used for "saved" messages with Undo. */
const Toaster = (props: ToasterProps) => (
  <Sonner
    theme="light"
    position="bottom-center"
    toastOptions={{
      unstyled: true,
      classNames: {
        toast:
          "flex w-full items-center justify-between gap-4 rounded-lg bg-navy-dark px-4 py-3 text-sm text-white shadow-lg",
        actionButton:
          "cursor-pointer rounded-md px-2 py-1 font-medium text-logo-accent hover:underline phone:min-h-11",
      },
    }}
    {...props}
  />
)

export { Toaster }
