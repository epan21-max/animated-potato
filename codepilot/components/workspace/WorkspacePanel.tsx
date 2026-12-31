"use client";

import { useEffect, useState } from "react";
import { Download, Folder, PanelRightClose, Play } from "lucide-react";
import { useWorkspaceStore } from "@/lib/workspace/store";
import { useChatStore } from "@/lib/client/chat-store";
import { FileTree } from "@/components/workspace/FileTree";
import { PreviewFrame } from "@/components/workspace/PreviewFrame";
import { cn } from "@/lib/utils";

type Tab = "files" | "preview" | "export";

const TABS: { id: Tab; label: string; Icon: typeof Folder }[] = [
  { id: "files", label: "Files", Icon: Folder },
  { id: "preview", label: "Preview", Icon: Play },
  { id: "export", label: "Export", Icon: Download },
];

/** Right-hand panel of the chat with the project file tree, a live preview and export. */
export function WorkspacePanel() {
  const open = useWorkspaceStore((s) => s.open);
  const tab = useWorkspaceStore((s) => s.tab);
  const setTab = useWorkspaceStore((s) => s.setTab);
  const close = useWorkspaceStore((s) => s.close);
  const conversationId = useChatStore((s) => s.conversationId);
  const project = useWorkspaceStore((s) => s.project);
  const files = useWorkspaceStore((s) => s.files);
  const load = useWorkspaceStore((s) => s.load);

  useEffect(() => {
    if (open && conversationId) void load(conversationId);
  }, [open, conversationId, load]);

  if (!open) return null;

  return (
    <aside className="flex h-full w-[40%] shrink-0 flex-col border-l border-line bg-canvas max-md:w-full" style={{ minWidth: 340 }} aria-label="Project workspace" data-testid="workspace-panel">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line px-2">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cn("inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[12.5px] transition-colors", tab === id ? "bg-surface-subtle text-ink" : "text-ink-muted hover:bg-surface-subtle/70 hover:text-ink")}>
            <Icon className="h-3.5 w-3.5" strokeWidth={1.5} /> {label}
          </button>
        ))}
        <span className="ml-2 hidden truncate font-mono text-[11.5px] text-ink-muted sm:inline">{project?.name ?? "No project"}</span>
        <button type="button" onClick={close} aria-label="Close workspace" title="Close workspace" className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-muted hover:bg-surface-subtle hover:text-ink">
          <PanelRightClose className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>
      </div>
      <div className="min-h-0 flex-1" role="tabpanel">
        {tab === "files" && <FileTree files={files} />}
        {tab === "preview" && <PreviewFrame />}
        {tab === "export" && <ExportTab />}
      </div>
    </aside>
  );
}

function ExportTab() {
  const conversationId = useChatStore((s) => s.conversationId);
  const project = useWorkspaceStore((s) => s.project);
  const files = useWorkspaceStore((s) => s.files);
  const [info, setInfo] = useState<string[] | null>(null);
  const template = project?.template ?? "static";
  const url = conversationId ? `/api/workspace/${encodeURIComponent(conversationId)}/export` : null;

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      <div>
        <p className="font-serif text-[18px] text-ink">{project?.name ?? "Project"}</p>
        <p className="mt-0.5 text-[13px] text-ink-muted">{files.length} file{files.length === 1 ? "" : "s"} · template {template}</p>
      </div>
      {url && (
        <a href={url} download className="inline-flex h-9 items-center justify-center gap-2 rounded-button bg-ink px-3 text-[13.5px] font-medium text-canvas hover:bg-ink/85">
          <Download className="h-4 w-4" strokeWidth={1.5} /> Download ZIP
        </a>
      )}
      <div>
        <p className="text-[13px] font-medium text-ink">Deploy</p>
        <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-ink-muted">
          {(info ?? deploySteps(template)).map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      </div>
      <p className="mt-auto text-[11.5px] text-ink-muted">The ZIP contains every project file and a README with these steps.</p>
    </div>
  );
}

function deploySteps(template: string): string[] {
  if (template === "next") return ["Push the folder to a Git repository.", "Import it in Netlify or Vercel; the Next.js preset is detected (build: next build, publish: .next).", "Or run npm install && npm run build && npm start on your own host."];
  return ["Unzip the download.", "Netlify: drag the folder onto app.netlify.com/drop.", "Vercel: run npx vercel inside the folder.", "GitHub Pages or any static host: upload the folder; the entry point is index.html."];
}
