"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ICON_OPTIONS, SkillIcon } from "@/components/skills/SkillIcon";
import { TriggerInput } from "@/components/skills/TriggerInput";
import { SidebarExpandButton } from "@/components/layout/SidebarExpandButton";
import { useChatStore } from "@/lib/client/chat-store";
import { countWords, slugify } from "@/lib/utils";
import { SKILL_CATEGORIES } from "@/lib/skills/validate";
import { SKILL_DESCRIPTION_MAX } from "@/lib/skills/skillMdParser";
import type { SkillRecord } from "@/lib/ai/protocol";

const CATEGORY_LABELS: Record<string, string> = { analysis: "Analysis", generation: "Generation", refactor: "Refactor", docs: "Docs", custom: "Custom" };

interface FormState {
  name: string;
  displayName: string;
  description: string;
  icon: string;
  category: string;
  systemPrompt: string;
  triggers: string[];
  enabled: boolean;
  autoInvoke: boolean;
}

const EMPTY: FormState = { name: "", displayName: "", description: "", icon: "puzzle", category: "custom", systemPrompt: "", triggers: [], enabled: true, autoInvoke: false };

export function SkillForm({ skillId, embedded, onSaved }: { skillId: string; embedded?: boolean; onSaved?: () => void }) {
  const router = useRouter();
  const isNew = skillId === "new";
  const loadSkills = useChatStore((s) => s.loadSkills);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [existing, setExisting] = useState<SkillRecord | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [nameTouched, setNameTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (isNew) return;
    fetch(`/api/skills/${skillId}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Skill not found.");
        const data = (await res.json()) as { skill: SkillRecord };
        setExisting(data.skill);
        setForm({
          name: data.skill.name,
          displayName: data.skill.displayName,
          description: data.skill.description,
          icon: data.skill.icon,
          category: data.skill.category,
          systemPrompt: data.skill.systemPrompt,
          triggers: data.skill.triggers,
          enabled: data.skill.enabled,
          autoInvoke: data.skill.autoInvoke,
        });
        setNameTouched(true);
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "Could not load the skill."))
      .finally(() => setLoading(false));
  }, [skillId, isNew]);

  const words = useMemo(() => countWords(form.systemPrompt), [form.systemPrompt]);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key as string]) {
      const next = { ...errors };
      delete next[key as string];
      setErrors(next);
    }
  };

  const save = async () => {
    setSaving(true);
    setErrors({});
    try {
      const res = await fetch(isNew ? "/api/skills" : `/api/skills/${skillId}`, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrors(data.fields ?? {});
        toast.error(data.message ?? "Could not save the skill.");
        return;
      }
      await loadSkills();
      toast.success(isNew ? `Created /${form.name}` : `Saved /${form.name}`);
      if (embedded) {
        onSaved?.();
        if (data.skill?.id) router.replace(`/skills/${data.skill.id}?tab=edit`);
        return;
      }
      router.push("/skills");
    } catch {
      toast.error("Could not reach the server.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    const res = await fetch(`/api/skills/${skillId}`, { method: "DELETE" });
    if (!res.ok && res.status !== 204) {
      toast.error("Could not delete the skill.");
      return;
    }
    await loadSkills();
    toast.success(`Deleted /${existing?.name}`);
    onSaved?.();
    router.push("/skills");
  };

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center text-[14px] text-ink-muted" aria-live="polite">
        Opening skill
      </div>
    );
  }

  const fieldClass = "block text-[13.5px] font-medium text-ink";
  const errorClass = "mt-1.5 text-[12.5px] text-danger";

  return (
    <div className={embedded ? "" : "min-h-0 flex-1 overflow-y-auto"}>
      <div className={embedded ? "" : "mx-auto w-full max-w-[720px] px-4 py-6 md:px-8 md:py-8"}>
        {!embedded && (
          <div className="-ml-2 flex items-center">
            <SidebarExpandButton />
            <Button variant="ghost" size="sm" onClick={() => router.push("/skills")}>
              <ArrowLeft className="h-4 w-4" strokeWidth={1.5} /> All skills
            </Button>
          </div>
        )}
        <h1 className={embedded ? "font-serif text-[22px] font-normal tracking-[-0.02em] text-ink" : "mt-3 font-serif text-[30px] font-normal leading-tight tracking-[-0.02em] text-ink"}>{isNew ? "New skill" : `Edit ${existing?.displayName}`}</h1>
        <p className="mt-1 text-[14px] leading-relaxed text-ink-muted">
          {isNew ? "A skill is a focused set of instructions the assistant applies when you type its slash command or when a message matches a trigger." : "Changes apply immediately to the slash menu and to auto-invocation."}
        </p>

        <div className="mt-8 flex flex-col gap-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="displayName" className={fieldClass}>Display name</label>
              <Input
                id="displayName"
                value={form.displayName}
                maxLength={60}
                placeholder="Code Reviewer"
                className="mt-1.5"
                onChange={(e) => {
                  set("displayName", e.target.value);
                  if (!nameTouched) set("name", slugify(e.target.value));
                }}
                aria-invalid={Boolean(errors.displayName)}
              />
              {errors.displayName && <p className={errorClass}>{errors.displayName}</p>}
            </div>
            <div>
              <label htmlFor="name" className={fieldClass}>Command</label>
              <div className="mt-1.5 flex items-center rounded-button border border-line bg-surface focus-within:border-ink/40 focus-within:ring-2 focus-within:ring-accent/20">
                <span className="pl-3 font-mono text-[14px] text-ink-muted">/</span>
                <input
                  id="name"
                  value={form.name}
                  maxLength={48}
                  spellCheck={false}
                  onChange={(e) => {
                    setNameTouched(true);
                    set("name", e.target.value.toLowerCase().replace(/\s+/g, "-"));
                  }}
                  aria-invalid={Boolean(errors.name)}
                  className="h-9 w-full bg-transparent px-2 font-mono text-[14px] text-ink focus:outline-none"
                />
              </div>
              {errors.name ? <p className={errorClass}>{errors.name}</p> : <p className="mt-1.5 text-[12.5px] text-ink-muted">Lowercase letters, numbers and hyphens.</p>}
            </div>
          </div>

          <div>
            <label htmlFor="description" className={fieldClass}>Description</label>
            <Textarea id="description" value={form.description} maxLength={SKILL_DESCRIPTION_MAX} rows={3} placeholder="What does this skill do, in one or two sentences?" className="mt-1.5" onChange={(e) => set("description", e.target.value)} aria-invalid={Boolean(errors.description)} />
            <div className="mt-1.5 flex justify-between text-[12.5px]">
              {errors.description ? <p className="text-danger">{errors.description}</p> : <p className="text-ink-muted">Shown in the slash menu and used by the auto-invoker.</p>}
              <p className="text-ink-muted">{form.description.length}/{SKILL_DESCRIPTION_MAX}</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <span className={fieldClass}>Icon</span>
              <div className="mt-1.5 grid grid-cols-9 gap-1 rounded-card border border-line bg-surface p-2">
                {ICON_OPTIONS.map(({ name, Icon }) => {
                  const active = form.icon === name;
                  return (
                    <button
                      key={name}
                      type="button"
                      title={name}
                      aria-label={`Icon ${name}`}
                      aria-pressed={active}
                      onClick={() => set("icon", name)}
                      className={`flex h-8 w-8 items-center justify-center rounded-[8px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink ${active ? "bg-accent-soft text-accent" : ""}`}
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.5} />
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label htmlFor="category" className={fieldClass}>Category</label>
              <div id="category" role="radiogroup" className="mt-1.5 flex flex-wrap gap-1.5">
                {SKILL_CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={form.category === c}
                    onClick={() => set("category", c)}
                    className={`h-9 rounded-button border px-3 text-[13.5px] transition-colors duration-150 ${form.category === c ? "border-ink bg-ink text-canvas" : "border-line bg-surface text-ink hover:bg-surface-subtle"}`}
                  >
                    {CATEGORY_LABELS[c]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between">
              <label htmlFor="systemPrompt" className={fieldClass}>System prompt</label>
              <span className={`text-[12.5px] ${words < 40 ? "text-warning" : "text-ink-muted"}`}>{words} words{words < 40 ? " · aim for 40 or more" : ""}</span>
            </div>
            <Textarea id="systemPrompt" value={form.systemPrompt} rows={12} spellCheck={false} placeholder="Describe the role, the method to follow and the output format. Be concrete: this text replaces generic behaviour." className="mt-1.5 font-mono text-[13px] leading-[1.6]" onChange={(e) => set("systemPrompt", e.target.value)} aria-invalid={Boolean(errors.systemPrompt)} />
            {errors.systemPrompt && <p className={errorClass}>{errors.systemPrompt}</p>}
          </div>

          <div>
            <label htmlFor="triggers" className={fieldClass}>Triggers</label>
            <div className="mt-1.5">
              <TriggerInput id="triggers" value={form.triggers} onChange={(t) => set("triggers", t)} />
            </div>
            <p className="mt-1.5 text-[12.5px] text-ink-muted">Phrases that make the classifier pick this skill automatically, for example "write tests" or "slow query".</p>
          </div>

          <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
            <label className="flex items-center justify-between gap-4">
              <span>
                <span className="block text-[14px] font-medium text-ink">Enabled</span>
                <span className="block text-[13px] text-ink-muted">Available in the slash menu and the skill picker.</span>
              </span>
              <Switch checked={form.enabled} onCheckedChange={(v) => set("enabled", v)} aria-label="Enabled" />
            </label>
            <label className="flex items-center justify-between gap-4">
              <span>
                <span className="block text-[14px] font-medium text-ink">Invoke automatically</span>
                <span className="block text-[13px] text-ink-muted">A fast classifier matches incoming messages against the triggers above.</span>
              </span>
              <Switch checked={form.autoInvoke} disabled={!form.enabled} onCheckedChange={(v) => set("autoInvoke", v)} aria-label="Invoke automatically" />
            </label>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-line pt-5">
            <div>{!isNew && <Button variant="danger" onClick={() => setConfirming(true)}><Trash2 className="h-4 w-4" strokeWidth={1.5} /> Delete skill</Button>}</div>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => (embedded ? router.push("/skills") : router.push("/skills"))}>Discard changes</Button>
              <Button variant="primary" onClick={() => void save()} disabled={saving}>{saving ? "Saving skill" : isNew ? "Create skill" : "Save skill"}</Button>
            </div>
          </div>
        </div>
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="max-w-sm">
          <DialogTitle>Delete /{existing?.name}?</DialogTitle>
          <DialogDescription>This removes the skill from the slash menu and from auto-invocation. It cannot be undone.</DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <DialogClose asChild><Button variant="secondary">Keep skill</Button></DialogClose>
            <Button variant="danger" onClick={() => void remove()}>Delete skill</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
