import * as React from "react";
import { cn } from "@/lib/utils";

/** shadcn-styled native checkbox so it submits with plain <form> server actions. */
function Checkbox({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  return (
    <input
      type="checkbox"
      data-slot="checkbox"
      className={cn("size-4 shrink-0 rounded-[4px] border border-input accent-[var(--primary)] shadow-xs", className)}
      {...props}
    />
  );
}

export { Checkbox };
