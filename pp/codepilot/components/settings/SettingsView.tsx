"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Download, Plug, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { ModelSelector } from "@/components/model/ModelSelector";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Spinner } from "@/components/ui/spinner";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { persistSettings, useSettingsStore } from "@/lib/client/settings-store";
import { downloadFromApi } from "@/lib/client/api";
import { useChatStore } from "@/lib/client/chat-store";
import type { RateLimitStatus } from "@/lib/ai/rateLimiter";
import { cn, formatSeconds } from "@/lib/utils";

interface Status {
  apiKey: { configured: boolean; masked: string };
  baseUrl: string;
  rateLimit: RateLimitStatus;
  queue: { active: number; pending: number; max: number };
}

export function SettingsView() {
  const s = useSettingsStore();
  const [status, setStatus] = useState<Status | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; detail?: string } | null>(null);
  const [confirming, setConfirming] = useState<"clear" | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/settings", { cache: "no-store" });
      if (res.ok) setStatus(await res.json());
    } catch {
      /* keep the last known status */
    }
  }, []);

  // The usage numbers come from the server-side limiter; poll so the bar moves as the window slides.
  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const testConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/models?remote=1", { cache: "no-store" });
      const data = (await res.json()) as { remote: { ok: boolean; error?: string; latencyMs?: number; upstreamCount?: number; missingUpstream?: string[] } };
      const r = data.remote;
      if (r.ok) {
        setTestResult({ ok: true, message: `Router reachable in ${r.latencyMs}ms, ${r.upstreamCount} models upstream.`, detail: r.missingUpstream?.length ? `Not offered upstream right now: ${r.missingUpstream.join(", ")}` : undefined });
      } else {
        setTestResult({ ok: false, message: r.error ?? "Router unreachable." });
      }
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : "Router unreachable." });
    } finally {
      setTesting(false);
    }
  };

  /** Apply locally, then persist; on failure reload the server copy and tell the user. */
  const save = (patch: Parameters<typeof persistSettings>[0]) => {
    useSettingsStore.getState().patch(patch);
    persistSettings(patch).catch(async (e: Error) => {
      toast.error(e.message);
      await refresh().then(() => fetch("/api/settings").then((r) => r.json()).then((d) => useSettingsStore.getState().applyServer(d.settings)).catch(() => {}));
    });
  };

  const resetLimiter = async () => {
    const res = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resetRateLimiter: true }) });
    if (res.ok) {
      toast.success("Rate limiter reset (debug only).");
      void refresh();
      void useChatStore.getState().refreshConversations();
    } else toast.error("Could not reset the limiter.");
  };

  const rl = status?.rateLimit;
  const pct = rl ? Math.min(100, (rl.count / rl.limit) * 100) : 0;
  const limitHit = Boolean(rl && rl.remaining <= 0 && rl.count >= rl.limit);

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Settings" description="Connection, appearance, skills, artifacts and memory." />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-12 md:px-8">
        <div className="mx-auto flex max-w-[680px] flex-col gap-8 pt-6">
          <Section title="General" description="Defaults for new chats. The interface ships in English in this version.">
            <Row label="Theme" value={<ThemeToggle />} />
            <Row
              label="Default model"
              value={
                <ModelSelector
                  value={s.defaultModel}
                  onChange={(m) => save({ defaultModel: m })}
                />
              }
            />
          </Section>

          <Section title="Connection" description="Credentials come from the server environment and never reach the browser.">
            <Row
              label="API key"
              value={
                <span className="flex items-center gap-2">
                  <span className="font-mono text-[13px]">{status?.apiKey.masked ?? "Checking"}</span>
                  {status && <Badge variant={status.apiKey.configured ? "success" : "danger"}>{status.apiKey.configured ? "Configured" : "Missing"}</Badge>}
                </span>
              }
            />
            <Row label="Router base URL" value={<span className="font-mono text-[13px]">{status?.baseUrl ?? "https://api.ikemm.xyz/v1"}</span>} />
            <Row
              label="Router status"
              value={
                <span className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => void testConnection()} disabled={testing}>
                    {testing ? <Spinner className="h-3.5 w-3.5" /> : <Plug className="h-3.5 w-3.5" strokeWidth={1.5} />} Test connection
                  </Button>
                  {testResult && <span className={cn("text-[13px]", testResult.ok ? "text-success" : "text-danger")}>{testResult.message}</span>}
                </span>
              }
            />
            {testResult?.detail && <p className="text-[12.5px] text-ink-muted sm:pl-[176px]">{testResult.detail}</p>}
          </Section>

          <Section title="Skills" description="How skills are picked for a message. Manual /commands always apply.">
            <Row
              label="Invoke skills automatically"
              value={<Switch checked={s.autoInvoke} aria-label="Invoke skills automatically" onCheckedChange={(v) => save({ autoInvoke: v })} />}
            />
            <RangeRow label="Classifier threshold" value={s.classifierThreshold} min={0.5} max={0.9} step={0.05} format={(v) => v.toFixed(2)} onChange={(v) => save({ classifierThreshold: v })} />
            <RangeRow label="Max skills per message" value={s.maxSkillsPerMessage} min={1} max={8} step={1} format={(v) => String(v)} onChange={(v) => save({ maxSkillsPerMessage: v })} />
          </Section>

          <Section title="Artifacts" description="Complete files in a reply are saved to the artifacts panel of the chat.">
            <Row label="Auto-detect files in replies" value={<Switch checked={s.autoDetectArtifacts} aria-label="Auto-detect files" onCheckedChange={(v) => save({ autoDetectArtifacts: v })} />} />
            <RangeRow label="Minimum lines to auto-extract" value={s.artifactMinLines} min={5} max={200} step={5} format={(v) => `${v} lines`} onChange={(v) => save({ artifactMinLines: v })} />
            <Row
              label="Preview background"
              value={
                <div role="radiogroup" aria-label="Preview theme" className="inline-flex rounded-button border border-line bg-surface p-0.5">
                  {(["light", "dark"] as const).map((t) => (
                    <button key={t} type="button" role="radio" aria-checked={s.previewTheme === t} onClick={() => save({ previewTheme: t })} className={cn("h-7 rounded-[6px] px-3 text-[13px] capitalize text-ink-muted hover:text-ink", s.previewTheme === t && "bg-surface-subtle text-ink")}>
                      {t}
                    </button>
                  ))}
                </div>
              }
            />
          </Section>

          <Section title="Memory" description="How much of the model's context a chat may use before it is summarized.">
            <RangeRow label="Warn at context usage" value={s.contextWarnPercent} min={50} max={100} step={5} format={(v) => `${v}%`} onChange={(v) => save({ contextWarnPercent: v })} />
            <Row label="Summarize automatically past the warning" value={<Switch checked={s.autoSummarize} aria-label="Summarize automatically" onCheckedChange={(v) => save({ autoSummarize: v })} />} />
          </Section>

          <Section title="API" description="The router allows 50 requests per minute and 3 concurrent requests. CodePilot queues the rest and retries on 429.">
            <div className="rounded-card border border-line bg-surface p-4">
              <div className="flex items-baseline justify-between">
                <span className="text-[14px] font-medium text-ink">Requests this minute</span>
                <span className={cn("font-mono text-[13px]", limitHit ? "text-danger" : pct >= 80 ? "text-warning" : "text-ink-muted")}>{rl ? `${rl.count} / ${rl.limit}` : "Measuring"}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-[4px] bg-surface-subtle" role="progressbar" aria-valuemin={0} aria-valuemax={rl?.limit ?? 50} aria-valuenow={rl?.count ?? 0}>
                <div className={cn("h-full rounded-[4px] transition-[width] duration-250 ease-standard", limitHit ? "bg-danger" : pct >= 80 ? "bg-warning" : "bg-accent")} style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-2 text-[13px] text-ink-muted" aria-live="polite">
                {rl && limitHit ? `Limit reached. The window frees up in ${formatSeconds(rl.retryAfterMs)}.` : rl ? `${rl.remaining} requests remaining.` : "Waiting for the server."}
              </p>
              <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-[13px]">
                <span className="text-ink-muted">Concurrent slots</span>
                <span className="font-mono text-[13px] text-ink-muted">{status ? `${status.queue.active} / ${status.queue.max} in use${status.queue.pending ? `, ${status.queue.pending} queued` : ""}` : "Measuring"}</span>
              </div>
              <div className="mt-3 flex justify-end">
                <Button variant="secondary" size="sm" onClick={() => void resetLimiter()}>Reset rate limiter (debug)</Button>
              </div>
            </div>
          </Section>

          <Section title="Keyboard" description="">
            <Row label="Open command palette" value={<span className="flex gap-1"><Kbd>Cmd</Kbd><Kbd>K</Kbd></span>} />
            <Row label="Send message" value={<span className="flex gap-1"><Kbd>Enter</Kbd><span className="text-[13px] text-ink-muted">or</span><Kbd>Cmd</Kbd><Kbd>Enter</Kbd></span>} />
            <Row label="New line inside a message" value={<span className="flex gap-1"><Kbd>Shift</Kbd><Kbd>Enter</Kbd></span>} />
            <Row label="Toggle sidebar / artifacts / memory" value={<span className="flex gap-1"><Kbd>Cmd</Kbd><Kbd>B</Kbd><span className="text-[13px] text-ink-muted">·</span><Kbd>Cmd</Kbd><Kbd>Shift</Kbd><Kbd>A</Kbd><span className="text-[13px] text-ink-muted">·</span><Kbd>Cmd</Kbd><Kbd>Shift</Kbd><Kbd>M</Kbd></span>} />
            <Row label="Keyboard shortcuts help" value={<span className="flex gap-1"><Kbd>Cmd</Kbd><Kbd>/</Kbd></span>} />
          </Section>

          <Section title="Danger zone" description="Exports include every conversation with its messages, artifacts and uploaded files.">
            <Row
              label="Export all data"
              value={
                <Button variant="secondary" size="sm" onClick={() => void downloadFromApi("/api/conversations/export", `codepilot-all-${new Date().toISOString().slice(0, 10)}.json`).catch((e: Error) => toast.error(e.message))}>
                  <Download className="h-3.5 w-3.5" strokeWidth={1.5} /> Export everything (JSON)
                </Button>
              }
            />
            <Row
              label="Clear all data"
              value={
                <Button variant="danger" size="sm" onClick={() => setConfirming("clear")}>
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Delete all conversations
                </Button>
              }
            />
          </Section>
        </div>
      </div>

      <Dialog open={confirming === "clear"} onOpenChange={(o) => !o && setConfirming(null)}>
        <DialogContent className="max-w-sm">
          <DialogTitle>Delete every conversation?</DialogTitle>
          <DialogDescription>All chats, messages, uploaded files and artifacts are removed. Skills and settings are kept. This cannot be undone.</DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
            <Button
              variant="danger"
              onClick={async () => {
                const res = await fetch("/api/conversations", { method: "DELETE" });
                setConfirming(null);
                if (!res.ok) {
                  toast.error("Could not clear the data.");
                  return;
                }
                useChatStore.getState().newChat();
                await useChatStore.getState().refreshConversations();
                toast.success("All conversations deleted.");
              }}
            >
              Delete everything
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-serif text-[22px] font-normal tracking-[-0.02em] text-ink">{title}</h2>
      {description && <p className="mt-1 max-w-[60ch] text-[13.5px] leading-relaxed text-ink-muted">{description}</p>}
      <div className="mt-4 flex flex-col gap-4">{children}</div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[176px_1fr] sm:items-center sm:gap-4">
      <span className="text-[14px] text-ink">{label}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-2">{value}</div>
    </div>
  );
}

function RangeRow({ label, value, min, max, step, format, onChange }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <Row
      label={label}
      value={
        <span className="flex w-full max-w-[320px] items-center gap-3">
          <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} className="flex-1 accent-[var(--accent)]" />
          <span className="w-16 text-right font-mono text-[12.5px] text-ink-muted">{format(value)}</span>
        </span>
      }
    />
  );
}
