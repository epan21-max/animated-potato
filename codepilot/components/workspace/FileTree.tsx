"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, File, FileCode2, Folder } from "lucide-react";
import { useWorkspaceStore, type WorkspaceFileMeta } from "@/lib/workspace/store";
import { FileViewer } from "@/components/workspace/FileViewer";
import { cn } from "@/lib/utils";

/** Folder tree of the project with the selected file's viewer underneath. */
export function FileTree({ files }: { files: WorkspaceFileMeta[] }) {
  const selected = useWorkspaceStore((s) => s.selected);
  const select = useWorkspaceStore((s) => s.select);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const tree = useMemo(() => buildTree(files), [files]);

  if (files.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center" data-testid="workspace-empty">
        <FileCode2 className="h-8 w-8 text-ink-muted" strokeWidth={1} />
        <p className="font-serif text-[20px] text-ink">No project yet</p>
        <p className="max-w-[34ch] text-[13.5px] leading-relaxed text-ink-muted">Switch to Agent mode and ask for a website, for example: “Build a landing page for a coffee shop”.</p>
      </div>
    );
  }

  const renderNodes = (nodes: TreeNode[], depth: number) =>
    nodes.map((node) =>
      node.type === "dir" ? (
        <div key={node.path}>
          <button type="button" onClick={() => setCollapsed((c) => { const n = new Set(c); if (n.has(node.path)) n.delete(node.path); else n.add(node.path); return n; })} aria-expanded={!collapsed.has(node.path)} className="flex w-full items-center gap-1 rounded-[5px] px-1.5 py-1 text-left text-[12.5px] text-ink hover:bg-surface-subtle" style={{ paddingLeft: 6 + depth * 12 }}>
            {collapsed.has(node.path) ? <ChevronRight className="h-3 w-3" strokeWidth={1.5} /> : <ChevronDown className="h-3 w-3" strokeWidth={1.5} />}
            <Folder className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} /> {node.name}
          </button>
          {!collapsed.has(node.path) && renderNodes(node.children!, depth + 1)}
        </div>
      ) : (
        <button key={node.path} type="button" onClick={() => void select(node.path)} className={cn("flex w-full items-center gap-1 rounded-[5px] py-1 pr-2 text-left font-mono text-[12.5px] hover:bg-surface-subtle", selected === node.path ? "bg-surface-subtle text-ink" : "text-ink-muted hover:text-ink")} style={{ paddingLeft: 20 + depth * 12 }} data-testid={`file-${node.path}`}>
          <File className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
          <span className="min-w-0 flex-1 truncate">{node.name}</span>
          <span className="text-[11px] text-ink-muted">{formatSize(node.size!)}</span>
        </button>
      ),
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 overflow-y-auto border-b border-line p-1.5" role="tree" aria-label="Project files">
        {renderNodes(tree, 0)}
      </div>
      <FileViewer />
    </div>
  );
}

interface TreeNode {
  name: string;
  path: string;
  type: "file" | "dir";
  size?: number;
  children?: TreeNode[];
}

export function buildTree(files: WorkspaceFileMeta[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const f of files) {
    const parts = f.path.split("/");
    let level = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      const isFile = i === parts.length - 1;
      let node = level.find((n) => n.name === part);
      if (!node) {
        node = { name: part, path, type: isFile ? "file" : "dir", size: isFile ? f.size : undefined, children: isFile ? undefined : [] };
        level.push(node);
      }
      if (!isFile) level = node.children!;
    });
  }
  const sort = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
    for (const n of nodes) if (n.children) sort(n.children);
  };
  sort(root);
  return root;
}

export function formatSize(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}
