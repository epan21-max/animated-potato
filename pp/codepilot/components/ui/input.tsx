import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "h-9 w-full rounded-button border border-line bg-surface px-3 text-[14px] text-ink placeholder:text-ink-muted/70 transition-colors duration-150 focus:border-ink/40 focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50",
      className,
    )}
    {...props}
  />
));
Input.displayName = "Input";
