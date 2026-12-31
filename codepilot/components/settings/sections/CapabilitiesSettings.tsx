"use client";

import { AlertTriangle } from "lucide-react";
import { Section } from "@/components/settings/Section";
import { SettingRow } from "@/components/settings/SettingRow";
import { Slider } from "@/components/settings/Slider";
import { Toggle } from "@/components/settings/Toggle";
import { Textarea } from "@/components/ui/textarea";
import { useSettingsStore } from "@/lib/settings/store";
import { parseDomainList } from "@/lib/settings/schema";

export function CapabilitiesSettings() {
  const c = useSettingsStore((st) => st.settings.capabilities);
  const set = (key: keyof typeof c, value: unknown) => useSettingsStore.getState().setSetting(`capabilities.${key}`, value);
  const reset = (section: "capabilities") => void useSettingsStore.getState().resetSection(section);

  return (
    <>
      <Section id="skills" title="Skills" description="Manual /commands always apply. Auto-invoke lets the classifier match skills to a message." onReset={() => void reset("capabilities")}>
        <SettingRow title="Invoke skills automatically" description="Sends the message to the classifier model to pick matching skills." control={<Toggle label="Invoke skills automatically" checked={c.skillAutoInvoke} onChange={(v) => set("skillAutoInvoke", v)} />} />
        <SettingRow title="Classifier threshold" description="Minimum confidence for an automatic match (0.5 is eager, 0.9 is strict)." control={<Slider label="Classifier threshold" value={c.skillAutoInvokeThreshold} min={0.5} max={0.9} step={0.05} format={(v) => v.toFixed(2)} onChange={(v) => set("skillAutoInvokeThreshold", v)} />} />
        <SettingRow title="Max skills per message" control={<Slider label="Max skills per message" value={c.maxSkillsPerMessage} min={1} max={8} step={1} format={(v) => `${v} skill${v === 1 ? "" : "s"}`} onChange={(v) => set("maxSkillsPerMessage", v)} />} />
      </Section>

      <Section id="agent" title="Agent" description="Agent mode lets the model call tools. The dedicated Agent page controls step limits and per-tool permissions.">
        <SettingRow title="Agent mode by default" description="New chats start with the agent toggle on." keywords="tools autonomous" control={<Toggle label="Agent mode by default" checked={c.agentModeDefault} onChange={(v) => set("agentModeDefault", v)} />} />
      </Section>

      <Section id="browser" title="Browser tool" description="Opens pages in the in-app browser and reads them from the server. Internal and private addresses are always blocked.">
        <SettingRow title="Enable browser tool" keywords="iframe web open navigate" control={<Toggle label="Enable browser tool" checked={c.browserTool} onChange={(v) => set("browserTool", v)} />} />
        <SettingRow title="Allowed domains" description="Whitelist. Empty allows every public domain; a domain also matches its subdomains." keywords="whitelist">
          <Textarea aria-label="Allowed domains" rows={3} spellCheck={false} placeholder={"example.com\ndocs.example.org"} value={c.browserAllowedDomains.join("\n")} onChange={(e) => set("browserAllowedDomains", parseDomainList(e.target.value))} onBlur={() => set("browserAllowedDomains", parseDomainList(c.browserAllowedDomains.join("\n")))} className="mt-2 w-full font-mono text-[12.5px]" />
        </SettingRow>
        <SettingRow title="Blocked domains" description="Blacklist. Always wins over the whitelist." keywords="blacklist">
          <Textarea aria-label="Blocked domains" rows={3} spellCheck={false} placeholder="twitter.com" value={c.browserBlockedDomains.join("\n")} onChange={(e) => set("browserBlockedDomains", parseDomainList(e.target.value))} className="mt-2 w-full font-mono text-[12.5px]" />
        </SettingRow>
        <SettingRow title="Allow localhost" description="Permit localhost and 127.0.0.1 for local development servers. Off keeps the loopback blocked." keywords="loopback 127.0.0.1 dev" control={<Toggle label="Allow localhost" checked={c.allowLocalhost} onChange={(v) => set("allowLocalhost", v)} />} />
      </Section>

      <Section id="web-fetch" title="Web fetch" description="browser_fetch / browser_extract read pages from the server (bypassing CORS), with a size limit of 5MB.">
        <SettingRow title="Enable web fetch" control={<Toggle label="Enable web fetch" checked={c.webFetch} onChange={(v) => set("webFetch", v)} />} />
        <SettingRow title="Fetch timeout" control={<Slider label="Fetch timeout" value={c.webFetchTimeout} min={3} max={60} step={1} format={(v) => `${v}s`} onChange={(v) => set("webFetchTimeout", v)} />} />
      </Section>

      <Section id="code-execution" title="Code execution" description="Runs JavaScript in an isolated sandbox (worker thread, no file system or network).">
        <SettingRow
          title="Enable JavaScript sandbox"
          description={c.codeExecution ? "On: the agent can propose run_javascript calls; each one still needs your confirmation." : "Off: run_javascript is hidden from the agent."}
          keywords="javascript run execute vm sandbox eval"
          control={<Toggle label="Enable JavaScript sandbox" checked={c.codeExecution} onChange={(v) => set("codeExecution", v)} />}
        >
          <p className="mt-2 flex items-start gap-2 rounded-[8px] border border-warning/30 bg-warning/10 px-3 py-2 text-[12.5px] leading-relaxed text-ink">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" strokeWidth={1.5} />
            <span>Executes model-written code on this machine. The sandbox blocks file and network access and stops after the timeout, but no sandbox is a perfect security boundary. Leave it off unless you need it.</span>
          </p>
        </SettingRow>
        <SettingRow title="Sandbox timeout" control={<Slider label="Sandbox timeout" value={c.codeExecutionTimeout} min={1} max={10} step={1} format={(v) => `${v}s`} disabled={!c.codeExecution} onChange={(v) => set("codeExecutionTimeout", v)} />} />
      </Section>

      <Section id="workspace" title="File workspace" description="Virtual project folder the website builder writes to (stored in the database, never on disk).">
        <SettingRow title="Enable file workspace" keywords="project build website files" control={<Toggle label="Enable file workspace" checked={c.fileWorkspace} onChange={(v) => set("fileWorkspace", v)} />} />
        <SettingRow title="Max files per project" control={<Slider label="Max files per project" value={c.maxFilesPerProject} min={5} max={500} step={5} format={(v) => `${v}`} disabled={!c.fileWorkspace} onChange={(v) => set("maxFilesPerProject", v)} />} />
        <SettingRow title="Max file size" control={<Slider label="Max file size" value={c.maxFileSizeKb} min={10} max={2048} step={10} format={(v) => (v >= 1024 ? `${(v / 1024).toFixed(1)} MB` : `${v} KB`)} disabled={!c.fileWorkspace} onChange={(v) => set("maxFileSizeKb", v)} />} />
      </Section>

      <Section id="artifacts" title="Artifacts" description="Complete files in a reply are saved to the artifacts panel of the chat.">
        <SettingRow title="Auto-detect files in replies" control={<Toggle label="Auto-detect files in replies" checked={c.autoDetectArtifacts} onChange={(v) => set("autoDetectArtifacts", v)} />} />
        <SettingRow title="Minimum lines to auto-extract" control={<Slider label="Minimum lines to auto-extract" value={c.artifactMinLines} min={5} max={200} step={5} format={(v) => `${v} lines`} disabled={!c.autoDetectArtifacts} onChange={(v) => set("artifactMinLines", v)} />} />
      </Section>

      <Section id="model-io" title="Model input and output" description="How messages are sent and how replies are shown.">
        <SettingRow title="Send images to vision models" description="Off sends image names as text placeholders even when the model supports vision. Not all models support images." keywords="vision image upload" control={<Toggle label="Send images to vision models" checked={c.vision} onChange={(v) => set("vision", v)} />} />
        <SettingRow title="Show reasoning" description="Models that stream reasoning tokens (DeepSeek and others) get a collapsible thinking block above the answer." keywords="thinking" control={<Toggle label="Show reasoning" checked={c.reasoningDisplay} onChange={(v) => set("reasoningDisplay", v)} />} />
        <SettingRow title="Streaming speed" description="Fast writes each token immediately; normal coalesces them per animation frame." control={
          <div role="radiogroup" aria-label="Streaming speed" className="inline-flex rounded-button border border-line bg-surface p-0.5">
            {(["normal", "fast"] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={c.streamingSpeed === m} onClick={() => set("streamingSpeed", m)} className={`h-7 rounded-[6px] px-3 text-[13px] capitalize ${c.streamingSpeed === m ? "bg-surface-subtle text-ink" : "text-ink-muted hover:text-ink"}`}>
                {m}
              </button>
            ))}
          </div>
        } />
      </Section>
    </>
  );
}
