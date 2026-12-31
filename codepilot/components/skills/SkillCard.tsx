"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowUpRight, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { SkillIcon } from "@/components/skills/SkillIcon";
import { useChatStore } from "@/lib/client/chat-store";
import { cn } from "@/lib/utils";
import type { SkillRecord } from "@/lib/ai/protocol";

export function SkillCard({ skill, onChanged }: { skill: SkillRecord; onChanged: () => void }) {
  const router = useRouter();
  const requestInsert = useChatStore((s) => s.requestInsert);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const patch = async (data: Partial<Pick<SkillRecord, "enabled" | "autoInvoke">>) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/skills/${skill.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message ?? "Could not update the skill.");
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the skill.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/skills/${skill.id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 204) throw new Error("Could not delete the skill.");
      toast.success(`Deleted /${skill.name}`);
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the skill.");
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <article className={cn("flex flex-col rounded-card border border-line bg-surface p-5 shadow-soft transition-colors duration-150 hover:border-ink/25", !skill.enabled && "opacity-70")}>
      <div className="flex items-start justify-between gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-card border border-line bg-surface-subtle text-ink">
          <SkillIcon icon={skill.icon} className="h-5 w-5" />
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {skill.autoInvoke && <Badge variant="accent">Auto</Badge>}
          {skill.builtin && <Badge>Built-in</Badge>}
          {skill.source === "upload" && <Badge>ZIP</Badge>}
        </div>
      </div>
      <h2 className="mt-4 text-[16px] font-medium leading-snug text-ink">
        <Link href={`/skills/${skill.id}`} className="hover:underline">{skill.displayName}</Link>
      </h2>
      <p className="mt-0.5 font-mono text-[12.5px] text-accent">/{skill.name}</p>
      <p className="mt-2 line-clamp-3 text-[14px] leading-relaxed text-ink-muted">{skill.description}</p>

      <div className="mt-4 flex flex-wrap gap-1">
        {(skill.triggers ?? []).slice(0, 4).map((t) => (
          <Badge key={t} className="font-mono font-normal">
            {t}
          </Badge>
        ))}
        {skill.triggers.length > 4 && <Badge>+{skill.triggers.length - 4}</Badge>}
      </div>

      <div className="mt-5 flex flex-col gap-2 border-t border-line pt-4 text-[13px]">
        <label className="flex items-center justify-between gap-3">
          <span className="text-ink">Enabled</span>
          <Switch checked={skill.enabled} disabled={busy} onCheckedChange={(v) => void patch({ enabled: v })} aria-label={`${skill.enabled ? "Disable" : "Enable"} ${skill.displayName}`} />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span className="text-ink-muted">Invoke automatically when a message matches</span>
          <Switch checked={skill.autoInvoke} disabled={busy || !skill.enabled} onCheckedChange={(v) => void patch({ autoInvoke: v })} aria-label={`${skill.autoInvoke ? "Disable" : "Enable"} automatic invocation for ${skill.displayName}`} />
        </label>
      </div>

      <div className="mt-4 flex items-center gap-1">
        <Button
          variant="secondary"
          size="sm"
          disabled={!skill.enabled}
          onClick={() => {
            requestInsert(`/${skill.name} `);
            router.push("/chat");
          }}
        >
          Try in chat <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => router.push(`/skills/${skill.id}`)}>
          <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} /> Open
        </Button>
        <Button variant="danger" size="icon-sm" className="ml-auto" aria-label={`Delete ${skill.displayName}`} onClick={() => setConfirming(true)}>
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
        </Button>
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="max-w-sm">
          <DialogTitle>Delete /{skill.name}?</DialogTitle>
          <DialogDescription>
            "{skill.displayName}" will be removed from the slash menu and from auto-invocation. This cannot be undone.
          </DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="secondary">Keep skill</Button>
            </DialogClose>
            <Button variant="danger" onClick={() => void remove()} disabled={busy}>
              Delete skill
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </article>
  );
}
