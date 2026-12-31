"use client";

import { useMemo } from "react";
import { Bot, ShieldCheck } from "lucide-react";
import { ToolPermissionTable, type ToolMeta } from "@/components/agent/ToolPermissionTable";
import { Section } from "@/components/settings/Section";
import { SettingRow } from "@/components/settings/SettingRow";
import { Slider } from "@/components/settings/Slider";
import { Toggle } from "@/components/settings/Toggle";
import { useSettingsStore } from "@/lib/settings/store";
import { cn } from "@/lib/utils";

export type { ToolMeta } from "@/components/agent/ToolPermissionTable";

export function AgentSettings({ tools }: { tools: ToolMeta[] }) {
  const a = useSettingsStore((st) => st.settings.agent);
  const capabilities = useSettingsStore((st) => st.settings.capabilities);
  const set = (key: keyof typeof a, value: unknown) => useSettingsStore.getState().setSetting(`agent.${key}`, value);
  const reset = (section: "agent") => void useSettingsStore.getState().resetSection(section);

  const tableTools = useMemo(() => tools.map((t) => ({ ...t, enabled: !t.requires || Boolean(capabilities[t.requires as keyof typeof capabilities]) })), [tools, capabilities]);
  const alwaysAllowed = Object.entries(a.toolPermissions).filter(([, v]) => v === "allow").map(([k]) => k);
  const blocked = Object.entries(a.toolPermissions).filter(([, v]) => v === "block").map(([k]) => k);

  return (
    <>
      <Section id="run" title="Run limits" description="Hard limits enforced by the server for every agent run." onReset={() => void reset("agent")}>
        <SettingRow title="Max steps per run" description="Each step is one model call plus its tool calls. The run stops with a clear message when the limit is reached." keywords="loop iterations" control={<Slider label="Max steps" value={a.maxSteps} min={1} max={25} step={1} format={(v) => `${v} step${v === 1 ? "" : "s"}`} onChange={(v) => set("maxSteps", v)} />} />
        <SettingRow title="Token budget per run" description="Stops the run once the model has produced this many tokens. 0 means no budget." control={<Slider label="Token budget" value={a.tokenBudget} min={0} max={200_000} step={1000} format={(v) => (v === 0 ? "unlimited" : `${(v / 1000).toFixed(0)}k`)} onChange={(v) => set("tokenBudget", v)} />} />
        <SettingRow title="Open the preview automatically" description="When the agent previews a website, switch to the preview tab." control={<Toggle label="Open the preview automatically" checked={a.autoOpenPreview} onChange={(v) => set("autoOpenPreview", v)} />} />
      </Section>

      <Section id="permissions" title="Tool permissions" description="Allow runs without asking, Ask shows a confirmation dialog, Block hides the tool from the model. Destructive tools default to Ask.">
        <SettingRow title="Auto-approve read-only tools" description="Read-only tools never change anything; with this on they run even when set to Ask." control={<Toggle label="Auto-approve read-only tools" checked={a.autoApproveReadOnly} onChange={(v) => set("autoApproveReadOnly", v)} />} />
        <ToolPermissionTable
          tools={tableTools}
          onChange={(tool, permission) => {
            const next = { ...a.toolPermissions };
            if (permission === tools.find((t) => t.name === tool)?.default) delete next[tool];
            else next[tool] = permission;
            set("toolPermissions", next);
          }}
        />
      </Section>

      <Section id="chips" title="Summary">
        <SettingRow title="Always allowed" description="Tools that never ask, including ones you approved with “Always allow”." control={<Chips items={alwaysAllowed} onRemove={(t) => onChangeRemove(t)} />} />
        <SettingRow title="Blocked" description="Tools the model cannot see or call." control={<Chips items={blocked} tone="danger" onRemove={(t) => onChangeRemove(t)} />} />
      </Section>

      <Section id="code-execution" title="Code execution">
        <SettingRow
          title="Enable JavaScript sandbox"
          description={capabilities.codeExecution ? "Enabled in Capabilities. run_javascript asks for confirmation on every call unless you set it to Allow." : "Turn it on under Capabilities → Code execution."}
          control={
            <button type="button" onClick={() => useSettingsStore.getState().setSetting("capabilities.codeExecution", !capabilities.codeExecution)} className={cn("inline-flex h-9 items-center gap-2 rounded-button border border-line bg-surface px-3 text-[13.5px] text-ink hover:bg-surface-subtle")}>
              <Bot className="h-3.5 w-3.5" strokeWidth={1.5} /> {capabilities.codeExecution ? "Enabled" : "Disabled"}
            </button>
          }
        />
        <SettingRow title="Browser tool" description="Enabled in Capabilities." control={<span className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted"><ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} /> {capabilities.browserTool ? "Enabled" : "Disabled"}</span>} />
        <SettingRow title="File workspace" description="Enabled in Capabilities." control={<span className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted"><ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} /> {capabilities.fileWorkspace ? "Enabled" : "Disabled"}</span>} />
      </Section>
    </>
  );

  function onChangeRemove(tool: string) {
    const next = { ...a.toolPermissions };
    delete next[tool];
    set("toolPermissions", next);
  }
}

function Chips({ items, onRemove, tone = "default" }: { items: string[]; onRemove: (item: string) => void; tone?: "default" | "danger" }) {
  if (items.length === 0) return <span className="text-[12.5px] text-ink-muted">None</span>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {items.map((t) => (
        <span key={t} className={cn("inline-flex items-center gap-1 rounded-[6px] border py-0.5 pl-2 pr-1 font-mono text-[12px]", tone === "danger" ? "border-danger/30 bg-danger/10 text-danger" : "border-success/30 bg-success/10 text-ink")}>
          {t}
          <button type="button" aria-label={`Remove ${t} from the list`} onClick={() => onRemove(t)} className="rounded-[4px] p-0.5 opacity-70 hover:opacity-100">
            <span aria-hidden="true">×</span>
          </button>
        </span>
      ))}
    </span>
  );
}
