"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Download, File as FileIcon, Folder, FolderOpen } from "lucide-react";
import type { SkillFileEntry, SkillRecord } from "@/lib/ai/protocol";
import { SkillForm } from "@/components/skills/SkillForm";
import { SkillIcon } from "@/components/skills/SkillIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Markdown } from "@/components/markdown/Markdown";
import { SidebarExpandButton } from "@/components/layout/SidebarExpandButton";
import { useChatStore } from "@/lib/client/chat-store";
import { downloadFromApi } from "@/lib/client/api";
import { cn, countWords } from "@/lib/utils";

type Tab = "preview" | "files" | "edit" | "raw";
const TABS: { id: Tab; label: string }[] = [
  { id: "preview", label: "Preview" },
  { id: "files", label: "Files" },
  { id: "edit", label: "Edit" },
  { id: "raw", label: "Raw" },
];

/** /skills/[id]: preview the SKILL.md, browse the package, edit metadata, edit the raw document, export. */
export function SkillDetailTabs({ skillId, initialTab }: { skillId: string; initialTab?: Tab }) {
  const router = useRouter();
  const loadSkills = useChatStore((s) => s.loadSkills);
  const [tab, setTab] = useState<Tab>(initialTab ?? "preview");
  const [skill, setSkill] = useState<SkillRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [raw, setRaw] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [openFolders, setOpenFolders] = useState<Set<string>>(new Set());

  const refresh = async () => {
    try {
      const res = await fetch(`/api/skills/${skillId}`);
      if (!res.ok) throw new Error("Skill not found.");
      const data = (await res.json()) as { skill: SkillRecord };
      setSkill(data.skill);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load the skill.");
      router.push("/skills");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skillId]);

  useEffect(() => {
    if (tab !== "raw" || !skill) return;
    fetch(`/api/skills/${skillId}/raw`)
      .then(async (res) => (res.ok ? ((await res.json()) as { raw: string }) : null))
      .then((d) => {
        if (d) {
          setRaw(d.raw);
          setDirty(false);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, skillId, skill?.updatedAt]);

  const saveRaw = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/skills/${skillId}/raw`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ raw }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message ?? "SKILL.md could not be saved.", { description: data.fields ? Object.values(data.fields as Record<string, string>).join(" ") : undefined });
        return;
      }
      for (const w of (data.warnings as string[]) ?? []) toast.warning(w);
      await loadSkills();
      toast.success("SKILL.md saved");
      setDirty(false);
      setSkill(data.skill);
    } catch {
      toast.error("Could not reach the server.");
    } finally {
      setSaving(false);
    }
  };

  const tree = useMemo(() => buildFileTree(skill?.files ?? []), [skill?.files]);

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center text-[14px] text-ink-muted" aria-live="polite">
        Opening skill
      </div>
    );
  }
  if (!skill) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="shrink-0 border-b border-line px-4 pb-3 pt-4 md:px-8">
        <div className="-ml-2 flex items-center">
          <SidebarExpandButton />
          <Button variant="ghost" size="sm" onClick={() => router.push("/skills")}>
            <ArrowLeft className="h-4 w-4" strokeWidth={1.5} /> All skills
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-card border border-line bg-surface-subtle text-ink">
              <SkillIcon icon={skill.icon} className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate font-serif text-[26px] font-normal leading-tight tracking-[-0.02em] text-ink">{skill.displayName}</h1>
              <p className="font-mono text-[12.5px] text-accent">/{skill.name}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="accent">{skill.category}</Badge>
              <Badge>{skill.source === "builtin" ? "Built-in" : skill.source === "upload" ? "Uploaded" : "Custom"}</Badge>
              <Badge>v{skill.version}</Badge>
              {!skill.enabled && <Badge variant="warning">Disabled</Badge>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => void downloadFromApi(`/api/skills/${skill.id}/export`, `${skill.name}.zip`).catch((e: Error) => toast.error(e.message))}>
              <Download className="h-4 w-4" strokeWidth={1.5} /> Export ZIP
            </Button>
          </div>
        </div>
      </header>

      <div role="tablist" aria-label="Skill views" className="flex shrink-0 gap-1 border-b border-line px-4 md:px-8">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn("-mb-px h-10 border-b-2 px-3 text-[13.5px] transition-colors duration-150", tab === t.id ? "border-ink text-ink" : "border-transparent text-ink-muted hover:text-ink")}
          >
            {t.label}
            {t.id === "raw" && dirty && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-accent" aria-label="Unsaved changes" />}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto" role="tabpanel">
        {tab === "preview" && (
          <div className="mx-auto w-full max-w-[760px] px-4 py-6 md:px-8">
            <p className="text-[14px] leading-relaxed text-ink-muted">{skill.description}</p>
            <div className="mt-3 flex flex-wrap gap-1">
              {skill.tags.map((t) => (
                <Badge key={t}>{t}</Badge>
              ))}
            </div>
            <div className="mt-6 rounded-card border border-line bg-surface p-5">
              <Markdown content={skill.systemPrompt} />
            </div>
            <p className="mt-4 text-[12.5px] text-ink-muted">{countWords(skill.systemPrompt)} words · by {skill.author}{skill.hasZip ? " · original package kept" : ""}</p>
          </div>
        )}

        {tab === "files" && (
          <div className="mx-auto w-full max-w-[760px] px-4 py-6 md:px-8">
            <p className="text-[13.5px] text-ink-muted">{skill.files.length} file{skill.files.length === 1 ? "" : "s"} in data/skills/{skill.name}/. Scripts are listed for reference only and are never executed.</p>
            <ul className="mt-4 flex flex-col gap-0.5">
              {tree.map((node) =>
                "children" in node ? (
                  <li key={node.path}>
                    <button type="button" onClick={() => setOpenFolders((s) => (s.has(node.path) ? new Set([...s].filter((p) => p !== node.path)) : new Set([...s, node.path])))} className="flex h-8 w-full items-center gap-2 rounded-[6px] px-2 text-left text-[13.5px] text-ink hover:bg-surface-subtle" aria-expanded={openFolders.has(node.path)}>
                      {openFolders.has(node.path) ? <FolderOpen className="h-4 w-4 text-warning" strokeWidth={1.5} /> : <Folder className="h-4 w-4 text-warning" strokeWidth={1.5} />}
                      <span className="font-mono">{node.name}/</span>
                    </button>
                    {openFolders.has(node.path) && (
                      <ul className="ml-4 flex flex-col gap-0.5">
                        {node.children.map((f) => (
                          <FileRow key={f.path} file={f} skillId={skill.id} />
                        ))}
                      </ul>
                    )}
                  </li>
                ) : (
                  <FileRow key={node.path} file={node} skillId={skill.id} />
                ),
              )}
            </ul>
          </div>
        )}

        {tab === "edit" && (
          <div className="mx-auto w-full max-w-[760px] px-4 py-6 md:px-8">
            <SkillForm skillId={skillId} embedded onSaved={() => { void refresh(); void loadSkills(); }} />
          </div>
        )}

        {tab === "raw" && (
          <div className="mx-auto flex w-full max-w-[900px] flex-col px-4 py-6 md:px-8">
            <p className="text-[13.5px] text-ink-muted">The raw SKILL.md. Frontmatter (between the --- lines) drives the name, description, triggers and category; the body is the system prompt. Saving updates the file on disk and the database.</p>
            <Textarea value={raw} onChange={(e) => { setRaw(e.target.value); setDirty(true); }} spellCheck={false} aria-label="Raw SKILL.md" className="mt-3 min-h-[480px] font-mono text-[12.5px] leading-[1.6]" />
            <div className="mt-3 flex items-center justify-between">
              <span className="text-[12.5px] text-ink-muted">{dirty ? "Unsaved changes" : "Up to date"} · {raw.length.toLocaleString()} characters</span>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => fetch(`/api/skills/${skillId}/raw`).then((r) => r.json()).then((d: { raw: string }) => { setRaw(d.raw); setDirty(false); })}>Discard</Button>
                <Button variant="primary" onClick={() => void saveRaw()} disabled={saving || !dirty}>{saving ? "Saving" : "Save SKILL.md"}</Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

type FileNode = { path: string; name: string; size: number; type: SkillFileEntry["type"] } | { path: string; name: string; children: SkillFileEntry[] };

function buildFileTree(files: SkillFileEntry[]): FileNode[] {
  const folders = new Map<string, SkillFileEntry[]>();
  const roots: FileNode[] = [];
  for (const f of files) {
    const idx = f.path.indexOf("/");
    if (idx === -1) {
      roots.push({ path: f.path, name: f.path, size: f.size, type: f.type });
      continue;
    }
    const folder = f.path.slice(0, idx);
    folders.set(folder, [...(folders.get(folder) ?? []), f]);
  }
  for (const [name, children] of folders) roots.push({ path: name, name, children });
  return roots.sort((a, b) => a.path.localeCompare(b.path));
}

function FileRow({ file, skillId }: { file: SkillFileEntry; skillId: string }) {
  return (
    <li className="flex h-8 items-center gap-2 rounded-[6px] px-2 text-[13px] hover:bg-surface-subtle">
      <FileIcon className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.5} />
      <a href={`/api/skills/${skillId}/assets/${file.path.split("/").map(encodeURIComponent).join("/")}`} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate font-mono text-ink hover:underline" title={file.type}>
        {file.path.split("/").pop()}
      </a>
      <span className="text-[11.5px] text-ink-muted">{file.type}</span>
      <span className="font-mono text-[11.5px] text-ink-muted">{formatSize(file.size)}</span>
    </li>
  );
}

function formatSize(n: number) {
  if (n < 1024) return `${n} B`;
  return `${(n / 1024).toFixed(1)} KB`;
}
