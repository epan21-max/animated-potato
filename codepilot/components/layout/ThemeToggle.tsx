"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useSettingsStore, type ThemeChoice } from "@/lib/client/settings-store";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const OPTIONS: { value: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "Light theme", Icon: Sun },
  { value: "dark", label: "Dark theme", Icon: Moon },
  { value: "system", label: "Follow system", Icon: Monitor },
];

export function ThemeToggle({ className, size = "md" }: { className?: string; size?: "md" | "sm" }) {
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  return (
    <div role="radiogroup" aria-label="Theme" className={cn("inline-flex items-center rounded-button border border-line bg-surface p-0.5", className)}>
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = theme === value;
        return (
          <Tooltip key={value}>
            <TooltipTrigger asChild>
              <button
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={label}
                onClick={() => setTheme(value)}
                className={cn(
                  "inline-flex items-center justify-center rounded-[6px] text-ink-muted transition-colors duration-150 hover:text-ink",
                  size === "sm" ? "h-6 w-7" : "h-7 w-9",
                  active && "bg-surface-subtle text-ink",
                )}
              >
                <Icon className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
