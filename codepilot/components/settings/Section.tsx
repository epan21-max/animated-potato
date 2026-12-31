"use client";

import type { ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
  /** Offer "Reset to defaults" for this settings section. */
  onReset?: () => void;
}

/** Serif heading + one-line description + rows, divided by hairlines. */
export function Section({ id, title, description, children, onReset }: Props) {
  return (
    <section id={id} className="settings-section scroll-mt-6" data-section-title={title.toLowerCase()}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-serif text-[22px] font-normal tracking-[-0.02em] text-ink">{title}</h2>
          {description && <p className="mt-1 max-w-[60ch] text-[13.5px] leading-relaxed text-ink-muted">{description}</p>}
        </div>
        {onReset && (
          <Button variant="ghost" size="sm" className="text-[12.5px] text-ink-muted" onClick={onReset} title={`Reset ${title} to defaults`}>
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} /> Reset
          </Button>
        )}
      </div>
      <div className="mt-2 divide-y divide-line/70">{children}</div>
    </section>
  );
}
