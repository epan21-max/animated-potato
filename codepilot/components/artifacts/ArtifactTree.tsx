"use client";

import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight, FileCode2, FileJson, FileText, FileVideo, Folder, FolderOpen, Globe, Image as ImageIcon } from "lucide-react";
import type { ArtifactRecord } from "@/lib/ai/protocol";
import { cn } from "@/lib/utils";

export type ArtifactFilter = "all" | "html" | "code" | "docs" | "images";

export const ARTIFACT_FILTERS: { id: ArtifactFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "html", label: "HTML" },
  { id: "code", label: "Code" },
  { id: "docs", label: "Docs" },
  { id: "images", label: "Images" },
];

export function matchesFilter(a: ArtifactRecord, filter: ArtifactFilter) {
  if (filter === "all") return true;
  if (filter === "html") return a.kind === "html";
  if (filter === "code") return a.kind === "code" || a.kind === "css" || a.kind === "json";
  if (filter === "docs") return a.kind === "markdown";
  return a.kind === "image";
}

interface TreeNode {
  name: string;
  path: string;
  children: TreeNode[];
  artifact?: ArtifactRecord;
}

/** Build a folder tree from virtual paths ("/src/index.ts"). */
export function buildTree(artifacts: ArtifactRecord[]): TreeNode {
  const root: TreeNode = { name: "", path: "", children: [] };
  for (const a of [...artifacts].sort((x, y) => x.path.localeCompare(y.path))) {
    const parts = a.path.replace(/^\//, "").split("/");
    let node = root;
    parts.forEach((part, i) => {
      const isLeaf = i === parts.length - 1;
      let child = node.children.find((c) => c.name === part);
      if (!child) {
        child = { name: part, path: parts.slice(0, i + 1).join("/"), children: [] };
        node.children.push(child);
      }
      if (isLeaf) child.artifact = a;
      node = child;
    });
  }
  return root;
}

interface Row {
  type: "folder" | "file";
  depth: number;
  node: TreeNode;
}

function flatten(node: TreeNode, depth: number, out: Row[], collapsed: Set<string>) {
  for (const child of node.children) {
    if (child.children.length > 0) {
      out.push({ type: "folder", depth, node: child });
      if (!collapsed.has(child.path)) flatten(child, depth + 1, out, collapsed);
    } else if (child.artifact) {
      out.push({ type: "file", depth, node: child });
    }
  }
}

export function artifactIcon(kind: string, name: string) {
  if (kind === "html") return Globe;
  if (kind === "markdown") return FileText;
  if (kind === "json") return FileJson;
  if (kind === "image") return ImageIcon;
  if (kind === "video") return FileVideo;
  if (/\.(css|scss)$/.test(name)) return FileCode2;
  return FileCode2;
}

interface Props {
  artifacts: ArtifactRecord[];
  selectedId: string | null;
  onSelect: (a: ArtifactRecord) => void;
}

/** Nested folder view; with more than 20 rows only the visible rows are rendered (virtualised). */
export function ArtifactTree({ artifacts, selectedId, onSelect }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const rows = useMemo(() => {
    const out: Row[] = [];
    flatten(buildTree(artifacts), 0, out, collapsed);
    return out;
  }, [artifacts, collapsed]);
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement: () => parentRef.current, estimateSize: () => 32, overscan: 8, enabled: rows.length > 20 });
  const items = rows.length > 20 ? virtualizer.getVirtualItems().map((v) => ({ row: rows[v.index], start: v.start })) : rows.map((row) => ({ row, start: null }));

  return (
    <div ref={parentRef} className="min-h-0 flex-1 overflow-y-auto py-1" role="tree" aria-label="Artifacts">
      {rows.length > 20 ? (
        <div style={{ height: `${virtualizer.getTotalSize()}px`, position: "relative" }}>
          {items.map(({ row, start }) => (
            <div key={row.node.path} style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${start}px)` }}>
              <TreeRow row={row} selectedId={selectedId} onSelect={onSelect} onToggle={() => setCollapsed((s) => (s.has(row.node.path) ? new Set([...s].filter((p) => p !== row.node.path)) : new Set([...s, row.node.path])))} collapsed={collapsed.has(row.node.path)} />
            </div>
          ))}
        </div>
      ) : (
        items.map(({ row }) => <TreeRow key={row.node.path} row={row} selectedId={selectedId} onSelect={onSelect} onToggle={() => setCollapsed((s) => (s.has(row.node.path) ? new Set([...s].filter((p) => p !== row.node.path)) : new Set([...s, row.node.path])))} collapsed={collapsed.has(row.node.path)} />)
      )}
    </div>
  );
}

function TreeRow({ row, selectedId, onSelect, onToggle, collapsed }: { row: Row; selectedId: string | null; onSelect: (a: ArtifactRecord) => void; onToggle: () => void; collapsed: boolean }) {
  const { node } = row;
  if (row.type === "folder") {
    return (
      <button type="button" role="treeitem" aria-expanded={!collapsed} onClick={onToggle} className="flex h-8 w-full items-center gap-1.5 rounded-[6px] pr-2 text-left text-[13px] text-ink-muted hover:bg-surface-subtle hover:text-ink" style={{ paddingLeft: 8 + row.depth * 14 }}>
        {collapsed ? <ChevronRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} /> : <ChevronDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />}
        {collapsed ? <Folder className="h-4 w-4 shrink-0 text-warning" strokeWidth={1.5} /> : <FolderOpen className="h-4 w-4 shrink-0 text-warning" strokeWidth={1.5} />}
        <span className="truncate">{node.name}</span>
      </button>
    );
  }
  const a = node.artifact!;
  const Icon = artifactIcon(a.kind, a.name);
  const active = a.id === selectedId;
  return (
    <button
      type="button"
      role="treeitem"
      aria-selected={active}
      onClick={() => onSelect(a)}
      className={cn("flex h-8 w-full items-center gap-1.5 rounded-[6px] pr-2 text-left text-[13px] transition-colors duration-150", active ? "bg-accent-soft text-ink" : "text-ink hover:bg-surface-subtle")}
      style={{ paddingLeft: 26 + row.depth * 14 }}
      title={a.path}
    >
      <Icon className={cn("h-4 w-4 shrink-0", a.kind === "html" ? "text-accent" : "text-ink-muted")} strokeWidth={1.5} />
      <span className="min-w-0 flex-1 truncate">{a.name}</span>
      {a.versionCount > 0 && <span className="rounded-[4px] bg-line/60 px-1 font-mono text-[10px] text-ink-muted">{a.versionCount}</span>}
    </button>
  );
}
