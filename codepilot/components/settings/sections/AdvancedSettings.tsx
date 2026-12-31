"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Activity, Eraser, Plug, RotateCcw } from "lucide-react";
import { Section } from "@/components/settings/Section";
import { SettingRow } from "@/components/settings/SettingRow";
import { Toggle } from "@/components/settings/Toggle";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { useSettingsStore } from "@/lib/settings/store";
import { fetchJson } from "@/lib/client/api";
import { formatSeconds } from "@/lib/utils";
import type { RateLimitStatus } from "@/lib/ai/rateLimiter";

interface Status {
  apiKey: { configured: boolean; masked: string; key: string | null };
  baseUrl: string;
  rateLimit: RateLimitStatus;
  queue: { active: number; pending: number; max: number };
}

export function AdvancedSettings() {
  const a = useSettingsStore((st) => st.settings.advanced);
  const set = (key: string, value: unknown) => useSettingsStore.getState().setSetting(`advanced.${key}`, value);
  const reset = (section: "advanced") => void useSettingsStore.getState().resetSection(section);
  const [status, setStatus] = useState<Status | null>(null);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; message: string; detail?: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const refresh = async () => {
    try {
      const res = await fetch("/api/settings", { cache: "no-store" });
      if (res.ok) setStatus((await res.json()) as Status);
    } catch {
      /* keep last */
    }
  };

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(id);
  }, []);

  const runTest = async () => {
    setTesting(true);
    setTest(null);
    try {
      const r = await fetchJson<{ ok: boolean; status: number; latencyMs: number; upstreamCount?: number; missingUpstream?: string[]; error?: string }>("/api/settings/test-connection", { method: "POST" });
      setTest({ ok: r.ok, message: r.ok ? `OK ${r.status} · ${r.latencyMs}ms · ${r.upstreamCount} models upstream` : r.error ?? `HTTP ${r.status}` , detail: r.ok && r.missingUpstream?.length ? `Not served upstream right now: ${r.missingUpstream.slice(0, 5).join(", ")}${r.missingUpstream.length > 5 ? "…" : ""}` : undefined });
    } catch (err) {
      setTest({ ok: false, message: err instanceof Error ? err.message : "Could not reach the server." });
    } finally {
      setTesting(false);
    }
  };

  const clearCache = async () => {
    await fetchJson("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "clearClassifierCache" }) });
    toast.success("Classifier and fetch caches cleared.");
  };

  const rl = status?.rateLimit;
  const pct = rl ? Math.min(100, (rl.count / rl.limit) * 100) : 0;
  const limitHit = Boolean(rl && rl.count >= rl.limit);

  return (
    <>
      <Section id="api" title="API endpoint" description="Configured on the server through environment variables; it cannot be changed from the browser." onReset={() => void reset("advanced")}>
        <SettingRow title="Router base URL" control={<span className="font-mono text-[13px] text-ink">{status?.baseUrl ?? "https://api.ikemm.xyz/v1"}</span>} />
        <SettingRow title="API key" description={status?.apiKey.configured ? "Configured on the server." : "Missing: add IKEM_API_KEY to .env.local and restart."} control={
          <span className="flex items-center gap-2">
            <span className="font-mono text-[13px] text-ink">{status?.apiKey.key ?? status?.apiKey.masked ?? "Checking"}</span>
            <span className={`rounded-[6px] border px-1.5 py-px text-[11.5px] font-medium ${status?.apiKey.configured ? "border-success/30 bg-success/10 text-success" : "border-danger/30 bg-danger/10 text-danger"}`}>{status?.apiKey.configured ? "Configured" : "Missing"}</span>
          </span>
        } />
        <SettingRow title="Test connection" description="Calls GET /models on the router and reports the status and latency." control={
          <span className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void runTest()} disabled={testing}>
              {testing ? <Spinner className="h-3.5 w-3.5" /> : <Plug className="h-3.5 w-3.5" strokeWidth={1.5} />} Test connection
            </Button>
            {test && <span className={`text-[13px] ${test.ok ? "text-success" : "text-danger"}`}>{test.message}</span>}
          </span>
        }>
          {test?.detail && <p className="mt-1 text-[12.5px] text-ink-muted">{test.detail}</p>}
        </SettingRow>
      </Section>

      <Section id="rate-limit" title="Rate limit" description="The router allows 50 requests per minute and 3 concurrent requests; CodePilot queues the rest and retries on 429.">
        <div className="rounded-card border border-line bg-surface p-4">
          <div className="flex items-baseline justify-between">
            <span className="text-[14px] font-medium text-ink">Requests this minute</span>
            <span className={`font-mono text-[13px] ${limitHit ? "text-danger" : pct >= 80 ? "text-warning" : "text-ink-muted"}`}>{rl ? `${rl.count} / ${rl.limit}` : "Measuring"}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-[4px] bg-surface-subtle" role="progressbar" aria-valuemin={0} aria-valuemax={rl?.limit ?? 50} aria-valuenow={rl?.count ?? 0}>
            <div className={`h-full rounded-[4px] transition-[width] duration-250 ease-standard ${limitHit ? "bg-danger" : pct >= 80 ? "bg-warning" : "bg-accent"}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-2 text-[13px] text-ink-muted" aria-live="polite">{rl && limitHit ? `Limit reached. The window frees up in ${formatSeconds(rl.retryAfterMs)}.` : rl ? `${rl.remaining} requests remaining.` : "Waiting for the server."}</p>
          <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-[13px]">
            <span className="text-ink-muted">Concurrent slots</span>
            <span className="font-mono text-[13px] text-ink-muted">{status ? `${status.queue.active} / ${status.queue.max} in use` : "Measuring"}</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-[13px]">
            <span className="text-ink-muted">Queue depth</span>
            <span className="font-mono text-[13px] text-ink-muted">{status ? `${status.queue.pending} queued` : "Measuring"}</span>
          </div>
          <div className="mt-3 flex justify-end">
            <Button variant="ghost" size="sm" onClick={async () => { await fetchJson("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "resetRateLimiter" }) }); void refresh(); }}>Reset rate limiter (debug)</Button>
          </div>
        </div>
      </Section>

      <Section id="cache" title="Cache">
        <SettingRow title="Classifier cache" description="Skill classifications are cached for 60 seconds and fetched pages for 5 minutes." control={<Button variant="secondary" size="sm" onClick={() => void clearCache()}><Eraser className="h-3.5 w-3.5" strokeWidth={1.5} /> Clear caches</Button>} />
      </Section>

      <Section id="developer" title="Developer tools">
        <SettingRow title="Show raw LLM requests in the console" description="Logs every request and response frame of the router to the browser console." keywords="verbose logging debug" control={<Toggle label="Show raw LLM requests" checked={a.verboseLogging} onChange={(v) => set("verboseLogging", v)} />} />
        <SettingRow title="Keyboard shortcuts" control={<span className="flex gap-1"><Kbd>Cmd</Kbd><Kbd>/</Kbd></span>} />
      </Section>

      <Section id="experimental" title="Experimental" description="Experimental — use at your own risk. These switches change how agent runs behave.">
        <SettingRow title="Show the full reasoning trace" description="Adds the messages sent to the model (prompts, tool results) under each agent run." control={<Toggle label="Show the full reasoning trace" checked={a.experimental.showTrace} onChange={(v) => set("experimental.showTrace", v)} />} />
        <SettingRow title="Confirm every navigation" description="Treats browser_navigate as destructive: the agent asks before leaving the current page." control={<Toggle label="Confirm every navigation" checked={a.experimental.confirmOnNavigate} onChange={(v) => set("experimental.confirmOnNavigate", v)} />} />
        <SettingRow title="Allow several tools per step" description="Off limits the agent to one tool call per step, which uses fewer requests but needs more steps." control={<Toggle label="Allow several tools per step" checked={a.experimental.multiToolRound} onChange={(v) => set("experimental.multiToolRound", v)} />} />
      </Section>

      <Section id="about" title="About">
        <SettingRow title="Version" control={<span className="inline-flex items-center gap-1.5 font-mono text-[13px] text-ink"><Activity className="h-3.5 w-3.5 text-accent" strokeWidth={1.5} /> {process.env.NEXT_PUBLIC_APP_VERSION ?? "2.1.0"}</span>} />
        <SettingRow title="Build" control={<span className="font-mono text-[13px] text-ink-muted">{typeof window !== "undefined" && (window as unknown as { __CODEPILOT_BUILD__?: string }).__CODEPILOT_BUILD__ ? (window as unknown as { __CODEPILOT_BUILD__: string }).__CODEPILOT_BUILD__ : "local"}</span>} />
        <SettingRow title="License" control={<span className="text-[13px] text-ink-muted">Private project</span>} />
      </Section>

      <div className="rounded-card border border-danger/30 bg-danger/[0.04] p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <RotateCcw className="h-4 w-4 text-danger" strokeWidth={1.5} />
          <h2 className="font-serif text-[20px] font-normal tracking-[-0.02em] text-ink">Reset all settings</h2>
        </div>
        <p className="mt-1 max-w-[60ch] text-[13.5px] leading-relaxed text-ink-muted">Every section returns to its defaults. Conversations, skills and projects are not touched.</p>
        <div className="mt-3">
          <Button variant="danger" size="sm" onClick={() => setConfirmReset(true)}>Reset all settings</Button>
        </div>
      </div>

      <Dialog open={confirmReset} onOpenChange={setConfirmReset}>
        <DialogContent className="max-w-sm">
          <DialogTitle>Reset every setting?</DialogTitle>
          <DialogDescription>Appearance, capabilities, notifications, privacy, model defaults and agent settings go back to their defaults.</DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
            <Button
              variant="danger"
              onClick={async () => {
                await useSettingsStore.getState().resetAll();
                setConfirmReset(false);
                toast.success("All settings reset to defaults.");
              }}
            >
              Reset everything
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
