"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, FileCode2, FileText, Image as ImageIcon, Package, Type } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ICON_OPTIONS } from "@/components/skills/SkillIcon";
import { SKILL_CATEGORIES, SKILL_DESCRIPTION_MAX } from "@/lib/skills/skillMdParser";
import type { SkillPackageInspection } from "@/lib/skills/install";
import type { SkillFileEntry } from "@/lib/ai/protocol";
import { SKILL_NAME_REGEX, formatBytesClient, slugify } from "@/lib/utils";

export interface SkillInstallFields {
  name: string;
  displayName: string;
  description: string;
  icon: string;
  category: string;
  autoInvoke: boolean;
}

interface Props {
  inspection: SkillPackageInspection;
  filename: string;
  busy: boolean;
  error?: string | null;
  onCancel: () => void;
  onInstall: (fields: SkillInstallFields, overwrite: boolean) => void;
}

const CATEGORY_LABELS: Record<string, string> = { analysis: "Analysis", generation: "Generation", refactor: "Refactor", docs: "Docs", debug: "Debug", custom: "Custom" };
const TYPE_LABELS: Record<SkillFileEntry["type"], string> = { markdown: "Markdown", script: "Script", template: "Template", asset: "Asset", other: "File" };

const fieldClass = "text-[13px] font-medium text-ink";

function FileRow({ file }: { file: SkillFileEntry }) {
  const Icon = file.type === "script" ? FileCode2 : file.type === "asset" ? ImageIcon : file.type === "template" || file.type === "markdown" ? FileText : Type;
  return (
    <li className="flex items-center gap-2 py-1.5 text-[12.5px]">
      <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted" strokeWidth={1.5} />
      <span className="min-w-0 flex-1 truncate font-mono text-ink" title={file.path}>
        {file.path}
      </span>
      <span className="shrink-0 text-ink-muted">{formatBytesClient(file.size)}</span>
      <Badge>{TYPE_LABELS[file.type]}</Badge>
    </li>
  );
}

/**
 * Review step of the manual ZIP upload: shows what the package declares (read
 * from its SKILL.md) with the derived defaults, lets the user edit the display
 * name, command, description, icon and category, then installs.
 */
export function SkillInstallDialog({ inspection, filename, busy, error, onCancel, onInstall }: Props) {
  const initial = inspection.fields;
  const [form, setForm] = useState<SkillInstallFields>({
    name: initial.name ?? "",
    displayName: initial.displayName ?? "",
    description: initial.description ?? "",
    icon: initial.icon ?? "puzzle",
    category: initial.category ?? "custom",
    autoInvoke: initial.autoInvoke ?? false,
  });
  const [nameTouched, setNameTouched] = useState(Boolean(initial.name));
  const [showFiles, setShowFiles] = useState(false);
  const [overwrite, setOverwrite] = useState(false);

  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    if (!SKILL_NAME_REGEX.test(form.name)) e.name = "Use 2-48 lowercase letters, numbers or hyphens.";
    if (form.displayName.trim().length < 2 || form.displayName.trim().length > 60) e.displayName = "Display name must be 2-60 characters.";
    if (form.description.trim().length < 10) e.description = "Describe the skill in at least 10 characters.";
    else if (form.description.length > SKILL_DESCRIPTION_MAX) e.description = `Keep the description under ${SKILL_DESCRIPTION_MAX} characters.`;
    return e;
  }, [form]);
  const valid = Object.keys(errors).length === 0 && (!inspection.exists || overwrite);

  const hiddenChars = inspection.skillMd.truncated ? inspection.skillMd.chars - inspection.skillMd.raw.length : 0;

  const set = <K extends keyof SkillInstallFields>(key: K, value: SkillInstallFields[K]) => setForm((f) => ({ ...f, [key]: value }));
  const derivedHas = (field: string) => inspection.derived.includes(field as SkillPackageInspection["derived"][number]);

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="flex max-h-[calc(100vh-2rem)] max-w-2xl flex-col p-0">
        <div className="border-b border-line px-6 pb-4 pt-6">
          <DialogTitle className="pr-8">Install skill from {filename}</DialogTitle>
          <DialogDescription>
            CodePilot read the package and its <code className="rounded bg-surface-subtle px-1 font-mono text-[12.5px]">SKILL.md</code>. Check the details below; everything can also be changed later under Skills.
          </DialogDescription>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="install-displayName" className={fieldClass}>
                Display name
              </label>
              <Input
                id="install-displayName"
                value={form.displayName}
                maxLength={60}
                className="mt-1.5"
                onChange={(e) => {
                  set("displayName", e.target.value);
                  if (!nameTouched) set("name", slugify(e.target.value));
                }}
                aria-invalid={Boolean(errors.displayName)}
              />
              {derivedHas("displayName") && !errors.displayName && <p className="mt-1.5 text-[12.5px] text-ink-muted">Not declared in the package; suggested from the command name.</p>}
              {errors.displayName && <p className="mt-1.5 text-[12.5px] text-danger">{errors.displayName}</p>}
            </div>
            <div>
              <label htmlFor="install-name" className={fieldClass}>
                Command
              </label>
              <div className="mt-1.5 flex items-center rounded-button border border-line bg-surface focus-within:border-ink/40 focus-within:ring-2 focus-within:ring-accent/20">
                <span className="pl-3 font-mono text-[14px] text-ink-muted">/</span>
                <input
                  id="install-name"
                  value={form.name}
                  maxLength={48}
                  spellCheck={false}
                  aria-invalid={Boolean(errors.name)}
                  onChange={(e) => {
                    setNameTouched(true);
                    set("name", e.target.value.toLowerCase().replace(/\s+/g, "-"));
                  }}
                  className="h-9 w-full bg-transparent px-2 font-mono text-[14px] text-ink focus:outline-none"
                />
              </div>
              {errors.name ? <p className="mt-1.5 text-[12.5px] text-danger">{errors.name}</p> : <p className="mt-1.5 text-[12.5px] text-ink-muted">Type this in a chat to run the skill.</p>}
            </div>
          </div>

          <div className="mt-4">
            <label htmlFor="install-description" className={fieldClass}>
              Description
            </label>
            <Textarea id="install-description" value={form.description} rows={4} maxLength={SKILL_DESCRIPTION_MAX} className="mt-1.5" onChange={(e) => set("description", e.target.value)} aria-invalid={Boolean(errors.description)} />
            <div className="mt-1.5 flex justify-between text-[12.5px]">
              {errors.description ? <p className="text-danger">{errors.description}</p> : <p className="text-ink-muted">Shown in the slash menu and used by the auto-invoker.</p>}
              <p className="text-ink-muted">
                {form.description.length}/{SKILL_DESCRIPTION_MAX}
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <span className={fieldClass}>Icon</span>
              <div className="mt-1.5 grid grid-cols-9 gap-1 rounded-card border border-line bg-surface p-2">
                {ICON_OPTIONS.map(({ name, Icon }) => {
                  const active = form.icon === name;
                  return (
                    <button key={name} type="button" title={name} aria-label={`Icon ${name}`} aria-pressed={active} onClick={() => set("icon", name)} className={`flex h-8 w-8 items-center justify-center rounded-[8px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink ${active ? "bg-accent-soft text-accent" : ""}`}>
                      <Icon className="h-4 w-4" strokeWidth={1.5} />
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <span className={fieldClass}>Category</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {SKILL_CATEGORIES.map((c) => (
                  <button key={c} type="button" aria-pressed={form.category === c} onClick={() => set("category", c)} className={`h-9 rounded-button border px-3 text-[13.5px] transition-colors duration-150 ${form.category === c ? "border-ink bg-ink text-canvas" : "border-line bg-surface text-ink hover:bg-surface-subtle"}`}>
                    {CATEGORY_LABELS[c]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="mt-4 flex items-center justify-between gap-4 rounded-card border border-line bg-surface p-4">
            <span>
              <span className="block text-[14px] font-medium text-ink">Invoke automatically</span>
              <span className="block text-[13px] text-ink-muted">Let the classifier run this skill when a message matches its triggers or description.</span>
            </span>
            <Switch checked={form.autoInvoke} onCheckedChange={(v) => set("autoInvoke", v)} aria-label="Invoke automatically" />
          </label>

          {inspection.exists && (
            <label className="mt-4 flex items-start gap-3 rounded-card border border-warning/40 bg-warning/10 p-4">
              <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} className="mt-0.5 h-4 w-4 accent-accent" aria-label="Replace the installed skill" />
              <span className="text-[13.5px] leading-relaxed text-ink">
                <strong>/{inspection.exists.displayName}</strong> is already installed{inspection.exists.builtin ? " as a built-in skill" : ""}. Tick to replace its prompt and files with this package.
              </span>
            </label>
          )}

          {inspection.warnings.length > 0 && (
            <div className="mt-4 flex gap-2.5 rounded-card border border-warning/30 bg-warning/5 p-3 text-[13px] text-ink">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.5} />
              <ul className="list-disc space-y-1 pl-4">
                {inspection.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-5 rounded-card border border-line bg-surface">
            <button type="button" onClick={() => setShowFiles((v) => !v)} aria-expanded={showFiles} className="flex w-full items-center gap-2 px-4 py-3 text-left text-[13.5px] font-medium text-ink hover:bg-surface-subtle">
              <Package className="h-4 w-4 text-ink-muted" strokeWidth={1.5} />
              Package contents
              <span className="text-ink-muted">
                {inspection.fileCount} file{inspection.fileCount === 1 ? "" : "s"} · {formatBytesClient(inspection.totalBytes)}
              </span>
              <ChevronDown className={`ml-auto h-4 w-4 text-ink-muted transition-transform duration-150 ${showFiles ? "rotate-180" : ""}`} strokeWidth={1.5} />
            </button>
            {showFiles && (
              <div className="border-t border-line px-4 py-3">
                <ul className="divide-y divide-line/60">
                  {inspection.files.map((f) => (
                    <FileRow key={f.path} file={f} />
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="mt-3">
            <p className="text-[12.5px] font-medium uppercase tracking-wide text-ink-muted">SKILL.md</p>
            <pre className="mt-1.5 max-h-56 overflow-auto rounded-card border border-line bg-surface-subtle p-3 font-mono text-[12px] leading-[1.55] text-ink" data-skill-md-preview>
              {inspection.skillMd.raw}
              {hiddenChars > 0 && `\n… ${hiddenChars.toLocaleString()} more characters`}
            </pre>
            <p className="mt-1.5 text-[12.5px] text-ink-muted">The text below the frontmatter is the prompt that runs when the skill is invoked ({inspection.skillMd.bodyChars.toLocaleString()} characters).</p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line px-6 py-4">
          <p className="min-w-0 flex-1 truncate text-[13px] text-danger" role="alert">
            {error}
          </p>
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => onInstall(form, overwrite)} disabled={!valid || busy} data-install-skill>
            {busy ? "Installing…" : inspection.exists ? "Replace skill" : "Install skill"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
