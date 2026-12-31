"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, X } from "lucide-react";
import { Section } from "@/components/settings/Section";
import { SettingRow } from "@/components/settings/SettingRow";
import { Slider } from "@/components/settings/Slider";
import { Toggle } from "@/components/settings/Toggle";
import { Select } from "@/components/settings/Select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useSettingsStore } from "@/lib/settings/store";
import { MODEL_META, modelsByCategory } from "@/lib/ai/models";
import { cn } from "@/lib/utils";

const MODEL_OPTIONS = modelsByCategory().flatMap((g) => g.models.map((m) => ({ value: m.id, label: m.label, hint: [g.label, m.supportsTools ? "tools" : null, m.supportsVision ? "vision" : null, m.free ? "free" : null].filter(Boolean).join(" · "), group: g.label })));
const HINT: Record<string, string> = { "ryna/deepseek-v4-pro": "Recommended: strong tool use", "ryna/grok-4.5": "Recommended: reasoning", "ryna/mistral-5-nano": "Recommended: fast and cheap", "ryna/deepseek-v4.1-flash-1214-free": "Free tier" };

export function ModelDefaultsSettings() {
  const m = useSettingsStore((st) => st.settings.modelDefaults);
  const set = (key: keyof typeof m, value: unknown) => useSettingsStore.getState().setSetting(`modelDefaults.${key}`, value);
  const reset = (section: "modelDefaults") => void useSettingsStore.getState().resetSection(section);
  const [advanced, setAdvanced] = useState(false);
  const [pickFallback, setPickFallback] = useState(false);

  const move = (index: number, dir: -1 | 1) => {
    const next = [...m.fallbackChain];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    set("fallbackChain", next);
  };

  return (
    <>
      <Section id="models" title="Models" description="Which model answers by default. You can still switch per chat from the header." onReset={() => void reset("modelDefaults")}>
        <SettingRow title="Default chat model" control={<Select ariaLabel="Default chat model" searchable value={m.chatModel} onChange={(v) => set("chatModel", v)} options={MODEL_OPTIONS} className="w-full max-w-[340px]" />} />
        <SettingRow title="Default agent model" description="Used for agent runs. Pick a model marked tools; the agent cannot call tools otherwise." control={<Select ariaLabel="Default agent model" searchable value={m.agentModel} onChange={(v) => set("agentModel", v)} options={MODEL_OPTIONS} className="w-full max-w-[340px]" />} />
        <SettingRow title="Classifier model" description="Decides which skills match a message. A fast or free model is enough." control={<Select ariaLabel="Classifier model" searchable value={m.classifierModel} onChange={(v) => set("classifierModel", v)} options={MODEL_OPTIONS} className="w-full max-w-[340px]" />} />
        <SettingRow title="Lock model per conversation" description="Opening an older chat restores the model it was last answered with, instead of the default." keywords="sticky per chat" control={<Toggle label="Lock model per conversation" checked={m.conversationModelLock} onChange={(v) => set("conversationModelLock", v)} />} />
      </Section>

      <Section id="fallback" title="Fallback chain" description="Tried in order when the chosen model hits its rate limit, times out or fails before answering.">
        <div className="py-3">
          <ol className="flex flex-col gap-1.5" aria-label="Fallback chain">
            {m.fallbackChain.length === 0 && <li className="text-[13px] text-ink-muted">No fallback. Add a model below.</li>}
            {m.fallbackChain.map((id, i) => {
              const meta = MODEL_META.find((x) => x.id === id);
              return (
                <li key={id} className="flex items-center gap-2 rounded-[8px] border border-line bg-surface px-2.5 py-1.5">
                  <span className="w-5 text-center font-mono text-[12px] text-ink-muted">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink">{meta?.label ?? id}</span>
                  {HINT[id] && <span className="hidden text-[12px] text-ink-muted sm:inline">{HINT[id]}</span>}
                  <Button variant="ghost" size="icon-sm" aria-label={`Move ${meta?.label ?? id} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-3.5 w-3.5" strokeWidth={1.5} /></Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Move ${meta?.label ?? id} down`} disabled={i === m.fallbackChain.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-3.5 w-3.5" strokeWidth={1.5} /></Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${meta?.label ?? id}`} onClick={() => set("fallbackChain", m.fallbackChain.filter((x) => x !== id))}><X className="h-3.5 w-3.5" strokeWidth={1.5} /></Button>
                </li>
              );
            })}
          </ol>
          {pickFallback ? (
            <div className="mt-2 w-full max-w-[340px]">
              <Select ariaLabel="Add fallback model" searchable value="" placeholder="Choose a model" onChange={(v) => { if (v && !m.fallbackChain.includes(v)) set("fallbackChain", [...m.fallbackChain, v]); setPickFallback(false); }} options={MODEL_OPTIONS.filter((o) => !m.fallbackChain.includes(o.value))} />
            </div>
          ) : (
            <Button variant="secondary" size="sm" className="mt-2" onClick={() => setPickFallback(true)}>Add fallback model</Button>
          )}
        </div>
      </Section>

      <Section id="sampling" title="Sampling" description="Sent with every chat and agent request. The router may ignore values a model does not support.">
        <SettingRow title="Temperature" description="Lower is more deterministic; 0.7 is a balanced default." control={<Slider label="Temperature" value={m.temperature} min={0} max={2} step={0.05} format={(v) => v.toFixed(2)} onChange={(v) => set("temperature", v)} />} />
        <SettingRow title="Max tokens" description="Upper bound for one reply." control={<input type="number" aria-label="Max tokens" min={256} max={32768} step={256} value={m.maxTokens} onChange={(e) => set("maxTokens", Math.max(256, Math.min(32768, Number(e.target.value) || 4096)))} className="h-9 w-28 rounded-button border border-line bg-surface px-3 text-right font-mono text-[13px] tabular-nums text-ink" />} />
        <SettingRow title="Advanced sampling" description="Top P and frequency/presence penalties." control={
          <button type="button" onClick={() => setAdvanced((v) => !v)} aria-expanded={advanced} className="inline-flex items-center gap-1 text-[13px] text-accent">
            {advanced ? <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} /> : <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />} {advanced ? "Hide" : "Show"}
          </button>
        } />
        {advanced && (
          <>
            <SettingRow title="Top P" control={<Slider label="Top P" value={m.topP} min={0.1} max={1} step={0.05} format={(v) => v.toFixed(2)} onChange={(v) => set("topP", v)} />} />
            <SettingRow title="Frequency penalty" control={<Slider label="Frequency penalty" value={m.frequencyPenalty} min={-2} max={2} step={0.1} format={(v) => v.toFixed(1)} onChange={(v) => set("frequencyPenalty", v)} />} />
            <SettingRow title="Presence penalty" control={<Slider label="Presence penalty" value={m.presencePenalty} min={-2} max={2} step={0.1} format={(v) => v.toFixed(1)} onChange={(v) => set("presencePenalty", v)} />} />
          </>
        )}
      </Section>

      <Section id="context" title="Context" description="How much of the context window a chat may use before it is summarized.">
        <SettingRow title="Warn at context usage" control={<Slider label="Warn at context usage" value={m.contextWarnPercent} min={50} max={100} step={5} format={(v) => `${v}%`} onChange={(v) => set("contextWarnPercent", v)} />} />
        <SettingRow title="Summarize automatically past the warning" control={<Toggle label="Summarize automatically" checked={m.autoSummarize} onChange={(v) => set("autoSummarize", v)} />} />
      </Section>

      <Section id="system-prompt" title="System prompt override" description={cn("Replaces the built-in base instructions for every chat and agent run. Skills are still appended.")}>
        <SettingRow title="Custom base prompt" description="Not recommended unless you know what you are doing. Leave empty to use the built-in prompt." keywords="system prompt custom">
          <Textarea value={m.systemPromptOverride} onChange={(e) => set("systemPromptOverride", e.target.value)} rows={8} aria-label="System prompt override" placeholder="Leave empty to use the built-in CodePilot instructions." className={cn("mt-2 w-full font-mono text-[12.5px]")} />
        </SettingRow>
      </Section>
    </>
  );
}
