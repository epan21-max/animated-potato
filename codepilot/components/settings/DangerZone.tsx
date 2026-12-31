import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

/** Red-tinted container for destructive actions (clear data, restore backup, reset). */
export function DangerZone({ title = "Danger zone", description, children }: { title?: string; description?: string; children: ReactNode }) {
  return (
    <section className="settings-section rounded-card border border-danger/30 bg-danger/[0.04] p-4 sm:p-5" data-section-title={title.toLowerCase()}>
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 text-danger" strokeWidth={1.5} />
        <h2 className="font-serif text-[20px] font-normal tracking-[-0.02em] text-ink">{title}</h2>
      </div>
      {description && <p className="mt-1 max-w-[60ch] text-[13.5px] leading-relaxed text-ink-muted">{description}</p>}
      <div className="mt-2 divide-y divide-danger/15">{children}</div>
    </section>
  );
}
