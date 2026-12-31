import { cn } from "@/lib/utils";

export function Spinner({ className }: { className?: string }) {
  return (
    <span className={cn("inline-block h-4 w-4 animate-spin rounded-full border-[1.5px] border-line border-t-accent", className)} aria-hidden="true" />
  );
}
