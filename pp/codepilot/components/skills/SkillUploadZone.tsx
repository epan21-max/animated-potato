"use client";

import { useCallback, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { PackageOpen, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useChatStore } from "@/lib/client/chat-store";
import { cn } from "@/lib/utils";

/** Drag-and-drop area + button for skill packages (.zip with a SKILL.md). */
export function SkillUploadZone({ compact }: { compact?: boolean }) {
  const loadSkills = useChatStore((s) => s.loadSkills);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duplicate, setDuplicate] = useState<{ name: string; displayName: string } | null>(null);
  const lastFile = useRef<File | null>(null);

  const upload = useCallback(
    async (file: File, overwrite = false) => {
      setBusy(true);
      setProgress(0);
      try {
        const form = new FormData();
        form.append("file", file, file.name);
        if (overwrite) form.append("overwrite", "true");
        const res = await new Promise<{ ok: boolean; status: number; body: Record<string, unknown> }>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open("POST", "/api/skills/upload");
          xhr.responseType = "json";
          xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
          xhr.onerror = () => reject(new Error("Could not reach the server."));
          xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, body: (xhr.response ?? {}) as Record<string, unknown> });
          xhr.send(form);
        });
        if (res.status === 409) {
          const existing = res.body.existing as { displayName: string } | undefined;
          setDuplicate({ name: String(res.body.message ?? file.name), displayName: existing?.displayName ?? "" });
          return;
        }
        if (!res.ok) throw new Error(String(res.body.message ?? "Upload failed."));
        await loadSkills();
        const skill = res.body.skill as { name: string; displayName: string } | undefined;
        toast.success(`Installed ${skill?.displayName ?? file.name}`, { description: `Type /${skill?.name ?? ""} in any chat to use it.` });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Upload failed.");
      } finally {
        setBusy(false);
        setProgress(0);
      }
    },
    [loadSkills],
  );

  const onDrop = useCallback(
    (files: File[]) => {
      const file = files[0];
      if (!file) return;
      if (!file.name.toLowerCase().endsWith(".zip")) {
        toast.error("Upload a .zip file containing a SKILL.md.");
        return;
      }
      lastFile.current = file;
      void upload(file);
    },
    [upload],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop, accept: { "application/zip": [".zip"] }, maxFiles: 1, multiple: false, noClick: true, noKeyboard: true });

  return (
    <>
      <div
        {...getRootProps({ role: undefined, tabIndex: undefined })}
        className={cn("relative", compact ? "" : "mt-5 flex flex-col items-center justify-center rounded-card border border-dashed border-line bg-surface px-6 py-10 text-center transition-colors duration-150", isDragActive && "border-accent bg-accent-soft/30")}
      >
        <input {...getInputProps()} aria-label="Upload skill ZIP" />
        {compact ? (
          <Button variant="secondary" onClick={() => {
            const input = document.createElement("input");
            input.type = "file";
            input.accept = ".zip,application/zip";
            input.onchange = () => {
              const f = input.files?.[0];
              if (f) void onDrop([f]);
            };
            input.click();
          }} disabled={busy} data-upload-button>
            <UploadCloud className="h-4 w-4" strokeWidth={1.5} /> {busy ? `Uploading ${progress}%` : "Upload ZIP"}
          </Button>
        ) : (
          <>
            <PackageOpen className="h-8 w-8 text-ink-muted" strokeWidth={1.5} />
            <p className="mt-3 text-[15px] font-medium text-ink">Drop a skill package here</p>
            <p className="mt-1 max-w-[46ch] text-[13px] leading-relaxed text-ink-muted">
              A .zip (max 10MB, up to 100 files) with a SKILL.md at its root. The frontmatter needs name, displayName, description, category and icon.
            </p>
            <Button variant="secondary" className="mt-4" disabled={busy} onClick={() => {
              const input = document.createElement("input");
              input.type = "file";
              input.accept = ".zip,application/zip";
              input.onchange = () => {
                const f = input.files?.[0];
                if (f) void onDrop([f]);
              };
              input.click();
            }}>
              <UploadCloud className="h-4 w-4" strokeWidth={1.5} /> {busy ? `Uploading ${progress}%` : "Upload Skill (.zip)"}
            </Button>
            {busy && (
              <div className="mt-3 h-1.5 w-48 overflow-hidden rounded-[4px] bg-line" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-accent transition-[width] duration-150" style={{ width: `${progress}%` }} />
              </div>
            )}
          </>
        )}
      </div>

      <Dialog open={duplicate !== null} onOpenChange={(o) => !o && setDuplicate(null)}>
        <DialogContent className="max-w-md">
          <DialogTitle>Skill "{duplicate?.name}" already exists</DialogTitle>
          <DialogDescription>
            {duplicate?.displayName ? `"${duplicate.displayName}" ` : ""}is already installed. Overwrite it with the uploaded package, or keep the current version.
          </DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <DialogClose asChild><Button variant="secondary">Keep existing</Button></DialogClose>
            <Button
              variant="primary"
              onClick={() => {
                const file = lastFile.current;
                setDuplicate(null);
                if (file) void upload(file, true);
              }}
            >
              Overwrite
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
