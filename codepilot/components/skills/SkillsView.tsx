"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Plus, Upload } from "lucide-react";
import { SkillUploadZone } from "@/components/skills/SkillUploadZone";
import { PageHeader } from "@/components/layout/PageHeader";
import { SkillCard } from "@/components/skills/SkillCard";
import { Button } from "@/components/ui/button";
import { useChatStore } from "@/lib/client/chat-store";
import { cn } from "@/lib/utils";

const FILTERS = ["All", "Analysis", "Generation", "Refactor", "Docs", "Debug", "Custom"] as const;
type Filter = (typeof FILTERS)[number];

export function SkillsView() {
  const router = useRouter();
  const skills = useChatStore((s) => s.skills);
  const skillsLoaded = useChatStore((s) => s.skillsLoaded);
  const loadSkills = useChatStore((s) => s.loadSkills);
  const [filter, setFilter] = useState<Filter>("All");
  const fileRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => (filter === "All" ? skills : skills.filter((s) => s.category === filter.toLowerCase())), [skills, filter]);
  const enabledCount = skills.filter((s) => s.enabled).length;

  const exportJson = async () => {
    try {
      const res = await fetch("/api/skills/export");
      if (!res.ok) throw new Error("Export failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `codepilot-skills-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${skills.length} skills`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed.");
    }
  };

  const importFile = async (file: File) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text()) as unknown;
    } catch {
      toast.error("That file is not a CodePilot JSON export.", { description: /\.zip$/i.test(file.name) ? "Use “Upload ZIP” to install a skill package." : undefined });
      return;
    }
    try {
      const res = await fetch("/api/skills/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? "Import failed.");
      await loadSkills();
      const parts = [data.created.length && `${data.created.length} added`, data.updated.length && `${data.updated.length} updated`, data.skipped.length && `${data.skipped.length} skipped`].filter(Boolean);
      if (data.skipped.length) toast.warning(`Imported: ${parts.join(", ")}`, { description: data.skipped.map((s: { name: string; reason: string }) => `${s.name}: ${s.reason}`).join("\n") });
      else toast.success(`Imported: ${parts.join(", ")}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Import failed. Use a file exported from CodePilot.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Skills"
        description={`${enabledCount} of ${skills.length} skills enabled. Each one is a SKILL.md folder under data/skills. Type / in a chat to use one, or let the classifier pick it from a trigger.`}
        actions={
          <>
            <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); }} />
            <SkillUploadZone compact />
            <Button variant="secondary" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" strokeWidth={1.5} /> Import JSON</Button>
            <Button variant="secondary" onClick={() => void exportJson()}><Download className="h-4 w-4" strokeWidth={1.5} /> Export JSON</Button>
            <Button variant="primary" onClick={() => router.push("/skills/new/edit")}><Plus className="h-4 w-4" strokeWidth={1.5} /> New skill</Button>
          </>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-8">
        <div role="tablist" aria-label="Filter by category" className="sticky top-0 z-10 -mx-4 flex gap-1 border-b border-line bg-canvas px-4 py-3 md:-mx-8 md:px-8">
          {FILTERS.map((f) => (
            <button
              key={f}
              role="tab"
              type="button"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={cn("h-8 rounded-button px-3 text-[13.5px] transition-colors duration-150", filter === f ? "bg-ink text-canvas" : "text-ink-muted hover:bg-surface-subtle hover:text-ink")}
            >
              {f}
            </button>
          ))}
        </div>

        {skillsLoaded && visible.length === 0 ? (
          <div className="mx-auto mt-16 max-w-md text-center">
            <p className="font-serif text-[24px] tracking-[-0.02em] text-ink">Nothing in {filter.toLowerCase()} yet</p>
            <p className="mt-2 text-[14px] text-ink-muted">Create a skill with a focused prompt, import one from JSON, or upload a SKILL.md package as a ZIP.</p>
          </div>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {visible.map((s) => (
              <SkillCard key={s.id} skill={s} onChanged={() => void loadSkills()} />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
