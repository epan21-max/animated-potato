"use client";

import { useState } from "react";
import { Download, Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Section } from "@/components/settings/Section";
import { SettingRow } from "@/components/settings/SettingRow";
import { Toggle } from "@/components/settings/Toggle";
import { Select } from "@/components/settings/Select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useSettingsStore } from "@/lib/settings/store";
import { downloadFromApi } from "@/lib/client/api";
import { useChatStore } from "@/lib/client/chat-store";

export function PrivacySettings() {
  const p = useSettingsStore((st) => st.settings.privacy);
  const set = (key: keyof typeof p, value: unknown) => useSettingsStore.getState().setSetting(`privacy.${key}`, value);
  const reset = (section: "privacy") => void useSettingsStore.getState().resetSection(section);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  const exportAll = async () => {
    const client = useSettingsStore.getState().settings;
    try {
      const res = await fetch("/api/settings/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client }) });
      if (!res.ok) throw new Error("Export failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `codepilot-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast.success("Backup downloaded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed.");
    }
  };

  const clearAll = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/data/clear", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target: "all", confirm: "DELETE" }) });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(data.message ?? "Could not clear the data.");
      useChatStore.getState().newChat();
      await useChatStore.getState().refreshConversations();
      toast.success("All conversations, agent runs and workspace files were deleted.");
      setConfirming(false);
      setTyped("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear the data.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Section id="retention" title="Retention" description="How long CodePilot keeps your conversations." onReset={() => void reset("privacy")}>
        <SettingRow title="Delete conversations after" description="Chats that have not been updated for this many days are removed automatically (pinned chats are kept). The check runs hourly. 0 keeps everything." keywords="retention auto delete expire" control={
          <span className="flex items-center gap-2">
            <Input type="number" min={0} max={3650} aria-label="Retention days" value={p.retentionDays} onChange={(e) => set("retentionDays", Math.max(0, Math.min(3650, Number(e.target.value) || 0)))} className="w-24 text-right tabular-nums" />
            <span className="text-[13px] text-ink-muted">days</span>
          </span>
        } />
      </Section>

      <Section id="agent-history" title="Agent history" description="What is stored about agent runs.">
        <SettingRow title="Store tool results" description="Off keeps only a short summary of each tool result (the live view is unaffected)." keywords="agent steps database" control={<Toggle label="Store tool results" checked={p.storeToolResults} onChange={(v) => set("storeToolResults", v)} />} />
        <SettingRow title="Auto-delete agent trace" description="Clears the step list and reasoning trace of finished runs after 24 hours; the messages stay." control={<Toggle label="Auto-delete agent trace" checked={p.autoDeleteTrace} onChange={(v) => set("autoDeleteTrace", v)} />} />
      </Section>

      <Section id="local-logs" title="Local logs" description="CodePilot has no analytics backend and never sends anything anywhere. These switches only decide whether a small log is kept in this browser.">
        <SettingRow title="Usage log" description="Records feature usage events locally (shown on the Data & Storage page)." keywords="analytics telemetry" control={<Toggle label="Usage log" checked={p.analytics} onChange={(v) => set("analytics", v)} />} />
        <SettingRow title="Crash log" description="Records uncaught errors locally to help with debugging." keywords="crash reports" control={<Toggle label="Crash log" checked={p.crashReports} onChange={(v) => set("crashReports", v)} />} />
      </Section>

      <Section id="server-logs" title="Server logs" description="What the server prints to its console.">
        <SettingRow title="Log level" control={<Select ariaLabel="Log level" value={p.logLevel} onChange={(v) => set("logLevel", v)} options={[{ value: "error", label: "error" }, { value: "warn", label: "warn" }, { value: "info", label: "info" }, { value: "debug", label: "debug" }]} />} />
      </Section>

      <Section id="api-key" title="API key" description="The key lives in the server environment. It is masked in the interface unless you choose to reveal it.">
        <SettingRow title="Show API key in the interface" description="When on, the Advanced page displays the full key." keywords="visibility reveal" control={<Toggle label="Show API key" checked={p.apiKeyVisibility} onChange={(v) => set("apiKeyVisibility", v)} />} />
      </Section>

      <Section id="encryption" title="Encryption at rest" description="The SQLite database is a plain file protected by the file-system permissions of the user running the server.">
        <SettingRow title="Data at rest" control={<span className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted"><Lock className="h-3.5 w-3.5" strokeWidth={1.5} /> SQLite file permissions</span>} />
      </Section>

      <Section id="export" title="Export">
        <SettingRow title="Export all data" description="One JSON file with every conversation, skill and setting." control={<Button variant="secondary" size="sm" onClick={() => void exportAll()}><Download className="h-3.5 w-3.5" strokeWidth={1.5} /> Download JSON</Button>} />
      </Section>

      <div className="rounded-card border border-danger/30 bg-danger/[0.04] p-4 sm:p-5">
        <h2 className="font-serif text-[20px] font-normal tracking-[-0.02em] text-ink">Clear all data</h2>
        <p className="mt-1 max-w-[60ch] text-[13.5px] leading-relaxed text-ink-muted">Removes every conversation, message, uploaded file, artifact, agent run and workspace file. Skills and settings are kept.</p>
        <div className="mt-3">
          <Button variant="danger" size="sm" onClick={() => setConfirming(true)}><Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Delete all data</Button>
        </div>
      </div>

      <Dialog open={confirming} onOpenChange={(o) => !o && (setConfirming(false), setTyped(""))}>
        <DialogContent className="max-w-sm">
          <DialogTitle>Delete every conversation?</DialogTitle>
          <DialogDescription>This also removes agent runs and workspace files. Skills and settings stay. This cannot be undone.</DialogDescription>
          <label className="mt-4 block text-[13px] text-ink-muted">
            Type <span className="font-mono text-ink">DELETE</span> to confirm
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" aria-label="Type DELETE to confirm" className="mt-1.5" />
          </label>
          <div className="mt-5 flex justify-end gap-2">
            <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
            <Button variant="danger" disabled={typed !== "DELETE" || busy} onClick={() => void clearAll()}>{busy ? "Deleting" : "Delete everything"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
