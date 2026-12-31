"use client";

import { useCallback, useState } from "react";
import { useDropzone } from "react-dropzone";
import { PackageOpen, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useChatStore } from "@/lib/client/chat-store";
import { SkillInstallDialog, type SkillInstallFields } from "@/components/skills/SkillInstallDialog";
import type { SkillPackageInspection } from "@/lib/skills/install";
import { cn } from "@/lib/utils";

type UploadResult = { ok: boolean; status: number; body: Record<string, unknown> };

/** POST the ZIP to /api/skills/upload (with optional form fields), reporting upload progress. */
function postZip(file: File, fields: Record<string, string>, onProgress?: (percent: number) => void): Promise<UploadResult> {
  const form = new FormData();
  form.append("file", file, file.name);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/skills/upload");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => reject(new Error("Could not reach the server."));
    xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, body: (xhr.response ?? {}) as Record<string, unknown> });
    xhr.send(form);
  });
}

const failure = (res: UploadResult, fallback: string) => String(res.body.message ?? fallback);

interface Review {
  file: File;
  inspection: SkillPackageInspection;
}

/** Drag-and-drop area + button for skill packages (.zip with a SKILL.md). */
export function SkillUploadZone({ compact }: { compact?: boolean }) {
  const loadSkills = useChatStore((s) => s.loadSkills);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [review, setReview] = useState<Review | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);

  const pickFile = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".zip,application/zip";
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) void onDrop([f]);
    };
    input.click();
  };

  /** Step 1: parse the package on the server (nothing is written) and open the review dialog. */
  const inspect = useCallback(
    async (file: File) => {
      setBusy(true);
      setProgress(0);
      try {
        const res = await postZip(file, { inspect: "1" }, setProgress);
        if (!res.ok) throw new Error(failure(res, "The package could not be read."));
        setInstallError(null);
        setReview({ file, inspection: res.body.inspection as SkillPackageInspection });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Upload failed.");
      } finally {
        setBusy(false);
        setProgress(0);
      }
    },
    [],
  );

  /** Step 2: install with the (edited) fields; a name clash comes back as 409 and is surfaced in the dialog. */
  const install = useCallback(
    async (file: File, fields: SkillInstallFields, overwrite: boolean) => {
      setBusy(true);
      setInstallError(null);
      try {
        const res = await postZip(file, { fields: JSON.stringify(fields), ...(overwrite ? { overwrite: "true" } : {}) }, setProgress);
        if (res.status === 409) {
          // The command was renamed to one that is already taken: show the replace option for that skill.
          const existing = res.body.existing as SkillPackageInspection["exists"] | undefined;
          if (existing) setReview((r) => (r ? { ...r, inspection: { ...r.inspection, exists: existing } } : r));
          setInstallError(`${String(res.body.message ?? "A skill with this command already exists.")} Tick the replace option to overwrite it.`);
          return;
        }
        if (!res.ok) {
          const fieldErrors = res.body.fields as Record<string, string> | undefined;
          throw new Error(fieldErrors ? Object.values(fieldErrors)[0] : failure(res, "Upload failed."));
        }
        await loadSkills();
        setReview(null);
        const skill = res.body.skill as { name: string; displayName: string } | undefined;
        const fileCount = Number(res.body.fileCount ?? 0);
        toast.success(`Installed ${skill?.displayName ?? file.name}`, { description: `${fileCount} file${fileCount === 1 ? "" : "s"} · type /${skill?.name ?? ""} in any chat to use it.` });
      } catch (err) {
        setInstallError(err instanceof Error ? err.message : "Upload failed.");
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
      if (file.size > 10 * 1024 * 1024) {
        toast.error("Skill packages are limited to 10MB.");
        return;
      }
      void inspect(file);
    },
    [inspect],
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
          <Button variant="secondary" onClick={pickFile} disabled={busy} data-upload-button>
            <UploadCloud className="h-4 w-4" strokeWidth={1.5} /> {busy ? `Reading ${progress}%` : "Upload ZIP"}
          </Button>
        ) : (
          <>
            <PackageOpen className="h-8 w-8 text-ink-muted" strokeWidth={1.5} />
            <p className="mt-3 text-[15px] font-medium text-ink">Drop a skill package here</p>
            <p className="mt-1 max-w-[46ch] text-[13px] leading-relaxed text-ink-muted">
              A .zip (max 10MB, up to 100 files) with a SKILL.md at its root or inside one folder. Only <code className="font-mono">name</code> and <code className="font-mono">description</code> are required; you review the display name, command and description before installing.
            </p>
            <Button variant="secondary" className="mt-4" onClick={pickFile} disabled={busy}>
              <UploadCloud className="h-4 w-4" strokeWidth={1.5} /> {busy ? `Reading ${progress}%` : "Upload Skill (.zip)"}
            </Button>
            {busy && (
              <div className="mt-3 h-1.5 w-48 overflow-hidden rounded-[4px] bg-line" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-accent transition-[width] duration-150" style={{ width: `${progress}%` }} />
              </div>
            )}
          </>
        )}
      </div>

      {review && (
        <SkillInstallDialog
          key={`${review.file.name}-${review.file.lastModified}`}
          inspection={review.inspection}
          filename={review.file.name}
          busy={busy}
          error={installError}
          onCancel={() => {
            setReview(null);
            setInstallError(null);
          }}
          onInstall={(fields, overwrite) => void install(review.file, fields, overwrite)}
        />
      )}
    </>
  );
}
