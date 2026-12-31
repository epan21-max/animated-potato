import { cn } from "@/lib/utils";

export function Kbd({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] border border-line bg-surface-subtle px-1 font-sans text-[11px] font-medium text-ink-muted",
        className,
      )}
      {...props}
    />
  );
}
