import * as React from "react"
import { cn } from "cn"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-[34px] w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:bg-surface disabled:text-muted-on-tint aria-invalid:border-error phone:h-11 phone:text-base",
        className
      )}
      {...props}
    />
  )
}

export { Input }
