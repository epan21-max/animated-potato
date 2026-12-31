import * as React from "react";
import { cn } from "@/lib/utils";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "w-full rounded-button border border-line bg-surface px-3 py-2 text-[14px] text-ink placeholder:text-ink-muted/70 transition-colors duration-150 focus:border-ink/40 focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50",
      className,
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";
