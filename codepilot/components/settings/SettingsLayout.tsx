"use client";

/**
 * Settings shell: category sidebar (240px) on the left, the selected page on
 * the right. Hosts the settings search box (Cmd+F focuses it), the auto-save
 * indicator and the per-page reset button.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { SidebarExpandButton } from "@/components/layout/SidebarExpandButton";
import { SettingsSidebar } from "@/components/settings/SettingsSidebar";
import { SETTINGS_PAGES, type SettingsPageId } from "@/components/settings/pages";
import { useSettingsStore } from "@/lib/settings/store";
import { cn } from "@/lib/utils";

/** Filter rows by the search query; sections without matches collapse. Returns the match count. */
export function applySettingsSearch(query: string): number {
  const q = query.trim().toLowerCase();
  const rows = Array.from(document.querySelectorAll<HTMLElement>(".settings-row"));
  let matches = 0;
  for (const row of rows) {
    const hit = !q || (row.dataset.search ?? row.textContent ?? "").toLowerCase().includes(q);
    row.hidden = !hit;
    if (hit) matches += 1;
  }
  for (const section of Array.from(document.querySelectorAll<HTMLElement>(".settings-section"))) {
    const visible = Array.from(section.querySelectorAll<HTMLElement>(".settings-row")).some((r) => !r.hidden);
    const onlyRows = section.querySelectorAll(".settings-row").length > 0;
    section.hidden = onlyRows && !visible;
    section.classList.toggle("ring-2", Boolean(q) && visible);
    section.classList.toggle("ring-accent/30", Boolean(q) && visible);
  }
  return matches;
}

export function SettingsLayout({ children, page }: { children: ReactNode; page: SettingsPageId }) {
  const pathname = usePathname();
  const status = useSettingsStore((s) => s.status);
  const message = useSettingsStore((s) => s.message);
  const resetSection = useSettingsStore((s) => s.resetSection);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const current = SETTINGS_PAGES.find((p) => p.id === page)!;

  // Cmd/Ctrl+F inside settings focuses our search instead of the browser's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f" && pathname.startsWith("/settings")) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pathname]);

  // Re-apply the filter whenever the query changes and after navigation.
  useEffect(() => {
    setMatches(applySettingsSearch(query));
  }, [query, page]);
  useEffect(() => {
    if (!query) return;
    const id = window.setInterval(() => setMatches(applySettingsSearch(query)), 600);
    return () => window.clearInterval(id);
  }, [query]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <SettingsSidebar page={page} query={query} onQuery={setQuery} matches={matches} status={status} message={message} searchRef={searchRef} />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Mobile category strip */}
        <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-2 py-1.5 md:hidden" aria-label="Settings sections">
          {SETTINGS_PAGES.map(({ id, label, Icon }) => (
            <Link key={id} href={`/settings/${id}`} aria-current={page === id ? "page" : undefined} className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] px-2.5 text-[13px]", page === id ? "bg-surface-subtle text-ink" : "text-ink-muted hover:bg-surface-subtle/70")}>
              <Icon className="h-3.5 w-3.5" strokeWidth={1.5} /> {label}
            </Link>
          ))}
        </nav>
        <header className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-4 md:px-8">
          <div className="min-w-0">
            <div className="-ml-2 flex items-center md:ml-0">
              <span className="md:hidden">
                <SidebarExpandButton />
              </span>
              <h1 className="font-serif text-[26px] font-normal leading-tight tracking-[-0.02em] text-ink">{current.label}</h1>
            </div>
            <p className="mt-1 max-w-[60ch] text-[14px] leading-relaxed text-ink-muted">{current.description}</p>
          </div>
          {current.resetSection && (
            <button type="button" onClick={() => void resetSection(current.resetSection!)} className="inline-flex h-8 items-center gap-1.5 rounded-button px-3 text-[13px] text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink">
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} /> Reset to defaults
            </button>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-16 md:px-8">
          <div className="mx-auto flex max-w-[760px] flex-col gap-10 pt-6 settings-content">{children}</div>
        </div>
      </main>

    </div>
  );
}
