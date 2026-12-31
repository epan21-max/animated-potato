"use client";

import { Command } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { SHORTCUTS, formatKeys } from "@/lib/client/shortcuts";

/** Cmd/Ctrl+/ : every keyboard shortcut, grouped. */
export function ShortcutsHelp({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const groups = ["Chat", "Navigation", "Panels"] as const;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogTitle className="flex items-center gap-2">
          <Command className="h-5 w-5 text-ink-muted" strokeWidth={1.5} /> Keyboard shortcuts
        </DialogTitle>
        <div className="mt-4 flex flex-col gap-5">
          {groups.map((g) => (
            <section key={g}>
              <h3 className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">{g}</h3>
              <ul className="mt-2 flex flex-col gap-1.5">
                {SHORTCUTS.filter((s) => s.group === g).map((s) => (
                  <li key={s.keys.join("+")} className="flex items-center justify-between gap-4 text-[14px]">
                    <span className="text-ink">
                      {s.label}
                      {s.browserReserved && <span className="ml-1.5 text-[11.5px] text-ink-muted">(browsers may reserve this)</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {formatKeys(s.keys).map((k, i) => (
                        <Kbd key={`${k}-${i}`}>{k}</Kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
