"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Database, Download, HardDrive, RefreshCw, Trash2, Upload } from "lucide-react";
import { Section } from "@/components/settings/Section";
import { SettingRow } from "@/components/settings/SettingRow";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useChatStore } from "@/lib/client/chat-store";
import { downloadFromApi, fetchJson } from "@/lib/client/api";
import { formatBytesClient as formatBytes } from "@/lib/utils";
import { clearLocalLogs, readCrashes, readUsage } from "@/lib/telemetry";
import { cn } from "@/lib/utils";

interface Stats {
  counts: { conversations: number; messages: number; skills: number; agentRuns: number; workspaceFiles: number; artifacts: number; chatFiles: number };
  breakdown: { key: string; label: string; rows: number; bytes: number }[];
  contentBytes: number;
  fileSizeBytes: number;
  reclaimableBytes: number;
}

const COLORS: Record<string, string> = { chat: "bg-accent", skills: "bg-success", agent: "bg-[#7a5bb5]", workspace: "bg-[#3b6ea8]", artifacts: "bg-warning" };

export function DataStorageSettings() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"restore" | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [usageCount, setUsageCount] = useState(0);
  const [crashCount, setCrashCount] = useState(0);

  const load = useCallback(async () => {
    try {
      setStats(await fetchJson<Stats>("/api/storage/stats", { cache: "no-store" } as RequestInit));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read storage stats.");
    }
  }, []);

  useEffect(() => {
    void load();
    setUsageCount(readUsage().length);
    setCrashCount(readCrashes().length);
  }, [load]);

  const clear = async (target: string, body: Record<string, unknown> = {}) => {
    setBusy(target);
    try {
      await fetchJson("/api/data/clear", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target, ...body }) });
      await useChatStore.getState().refreshConversations();
      if (target === "conversations" || target === "oldConversations") useChatStore.getState().newChat();
      toast.success("Done.");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear.");
    } finally {
      setBusy(null);
    }
  };

  const vacuum = async () => {
    setBusy("vacuum");
    try {
      setStats(await fetchJson<Stats>("/api/storage/stats", { method: "POST" } as RequestInit));
      toast.success("Database compacted.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "VACUUM failed.");
    } finally {
      setBusy(null);
    }
  };

  const restore = async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    form.append("confirm", typed);
    setBusy("restore");
    try {
      const res = await fetch("/api/backup", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { message?: string; previousBackup?: string };
      if (!res.ok) throw new Error(data.message ?? "Restore failed.");
      toast.success("Database restored", { description: data.previousBackup ? `Previous database kept as ${data.previousBackup}.` : undefined });
      setConfirming(null);
      setTyped("");
      await load();
      await useChatStore.getState().refreshConversations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Restore failed.");
    } finally {
      setBusy(null);
    }
  };

  const total = stats ? Math.max(stats.contentBytes, 1) : 1;

  return (
    <>
      <Section id="usage" title="Storage usage" description="Text stored per area, plus the size of the SQLite file (which also includes indexes).">
        <div className="py-3">
          <div className="flex items-baseline justify-between">
            <span className="text-[14px] font-medium text-ink">Database file</span>
            <span className="font-mono text-[13px] text-ink-muted">{stats ? formatBytes(stats.fileSizeBytes) : "Measuring"}</span>
          </div>
          <div className="mt-2 flex h-3 overflow-hidden rounded-[4px] bg-surface-subtle" role="progressbar" aria-label="Storage by area" aria-valuemin={0} aria-valuemax={stats?.contentBytes ?? 0} aria-valuenow={stats?.contentBytes ?? 0}>
            {stats?.breakdown.map((b) => (
              <div key={b.key} className={cn("h-full", COLORS[b.key] ?? "bg-line")} style={{ width: `${(b.bytes / total) * 100}%` }} title={`${b.label}: ${formatBytes(b.bytes)}`} />
            ))}
          </div>
          {stats && (
            <ul className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2">
              {stats.breakdown.map((b) => (
                <li key={b.key} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-ink">
                    <span className={cn("h-2.5 w-2.5 rounded-[3px]", COLORS[b.key] ?? "bg-line")} aria-hidden="true" /> {b.label}
                  </span>
                  <span className="font-mono text-[12.5px] tabular-nums text-ink-muted">
                    {b.rows} {b.rows === 1 ? "row" : "rows"} · {formatBytes(b.bytes)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {stats?.reclaimableBytes ? (
            <p className="mt-3 text-[12.5px] text-ink-muted">{formatBytes(stats.reclaimableBytes)} of free pages can be reclaimed with VACUUM.</p>
          ) : null}
          {error && <p className="mt-2 text-[13px] text-danger">{error}</p>}
        </div>
        <div className="grid grid-cols-2 gap-3 py-3 sm:grid-cols-4">
          <Stat label="Conversations" value={stats?.counts.conversations} />
          <Stat label="Messages" value={stats?.counts.messages} />
          <Stat label="Skills" value={stats?.counts.skills} />
          <Stat label="Agent runs" value={stats?.counts.agentRuns} />
          <Stat label="Workspace files" value={stats?.counts.workspaceFiles} />
          <Stat label="Artifacts" value={stats?.counts.artifacts} />
          <Stat label="Uploads" value={stats?.counts.chatFiles} />
          <Stat label="Usage events" value={usageCount} />
          <Stat label="Crash entries" value={crashCount} />
        </div>
      </Section>

      <Section id="maintenance" title="Maintenance">
        <SettingRow title="Compact database" description="Runs VACUUM: rebuilds the SQLite file and frees unused pages." keywords="vacuum" control={<Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void vacuum()}>{busy === "vacuum" ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />} VACUUM</Button>} />
        <SettingRow title="Download backup" description="The SQLite database file, ready to restore here or open with any SQLite tool." keywords="backup sqlite" control={<Button variant="secondary" size="sm" onClick={() => void downloadFromApi("/api/backup", `codepilot-${new Date().toISOString().slice(0, 10)}.db`).catch((e: Error) => toast.error(e.message))}><Download className="h-3.5 w-3.5" strokeWidth={1.5} /> Download .db</Button>} />
        <SettingRow title="Clear local logs" description={`Usage log (${usageCount} events) and crash log (${crashCount} entries) kept in this browser.`} control={<Button variant="secondary" size="sm" onClick={() => { clearLocalLogs(); setUsageCount(0); setCrashCount(0); toast.success("Local logs cleared."); }}>Clear</Button>} />
      </Section>

      <Section id="cleanup" title="Cleanup">
        <SettingRow title="Clear old conversations" description="Deletes chats that have not been updated in 30 days (pinned chats are kept)." keywords="old 30 days prune" control={<Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void clear("oldConversations", { days: 30 })}><Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Clear 30+ days</Button>} />
        <SettingRow title="Clear agent runs" description="Removes step lists and traces from every agent run; the messages stay." control={<Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void clear("agentRuns")}><Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Clear runs</Button>} />
        <SettingRow title="Clear workspace files" description="Deletes every website project and its files." control={<Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void clear("workspace")}><Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Clear files</Button>} />
        <SettingRow title="Clear artifacts" description="Deletes artifacts and their version history." control={<Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void clear("artifacts")}><Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Clear artifacts</Button>} />
        <SettingRow title="Delete all conversations" description="Every chat with its messages, uploads and artifacts." control={<Button variant="danger" size="sm" disabled={busy !== null} onClick={() => void clear("conversations")}><Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Delete all chats</Button>} />
      </Section>

      <div className="rounded-card border border-danger/30 bg-danger/[0.04] p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-danger" strokeWidth={1.5} />
          <h2 className="font-serif text-[20px] font-normal tracking-[-0.02em] text-ink">Restore backup</h2>
        </div>
        <p className="mt-1 max-w-[60ch] text-[13.5px] leading-relaxed text-ink-muted">Replaces the whole database with an uploaded CodePilot .db file. The current database is kept next to it with a timestamp.</p>
        <div className="mt-3">
          <Button variant="danger" size="sm" onClick={() => setConfirming("restore")}><Upload className="h-3.5 w-3.5" strokeWidth={1.5} /> Restore database</Button>
        </div>
      </div>

      <Dialog open={confirming === "restore"} onOpenChange={(o) => !o && (setConfirming(null), setTyped(""))}>
        <DialogContent className="max-w-sm">
          <DialogTitle>Restore a database backup?</DialogTitle>
          <DialogDescription>Everything currently stored is replaced by the uploaded file. A copy of the current database is kept on the server.</DialogDescription>
          <label className="mt-4 block text-[13px] text-ink-muted">
            Type <span className="font-mono text-ink">DELETE</span> to confirm
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" aria-label="Type DELETE to confirm" className="mt-1.5" />
          </label>
          <label className="mt-3 block text-[13px] text-ink-muted">
            Backup file
            <Input type="file" accept=".db,.sqlite,.sqlite3" disabled={typed !== "DELETE"} onChange={(e) => { const f = e.target.files?.[0]; if (f) void restore(f); }} className="mt-1.5" />
          </label>
          <div className="mt-5 flex justify-end gap-2">
            <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
          </div>
        </DialogContent>
      </Dialog>

      <p className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
        <HardDrive className="h-3.5 w-3.5" strokeWidth={1.5} /> Storage is read live from the database; the refresh happens after each action.
      </p>
    </>
  );
}

function Stat({ label, value }: { label: string; value?: number }) {
  return (
    <div className="rounded-[8px] border border-line bg-surface px-3 py-2">
      <p className="text-[12px] text-ink-muted">{label}</p>
      <p className="font-mono text-[18px] tabular-nums text-ink">{value ?? "–"}</p>
    </div>
  );
}
