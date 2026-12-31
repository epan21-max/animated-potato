"use client";

import { Check, Monitor, Moon, Sun } from "lucide-react";
import { Section } from "@/components/settings/Section";
import { SettingRow } from "@/components/settings/SettingRow";
import { Slider } from "@/components/settings/Slider";
import { Toggle } from "@/components/settings/Toggle";
import { Select } from "@/components/settings/Select";
import { Textarea } from "@/components/ui/textarea";
import { useSettingsStore, type ThemeChoice } from "@/lib/settings/store";
import { ACCENT_PRESETS, CODE_FONTS } from "@/lib/settings/schema";
import { cn } from "@/lib/utils";

export function AppearanceSettings() {
  const s = useSettingsStore((st) => st.settings.appearance);
  const set = (key: keyof typeof s, value: unknown) => useSettingsStore.getState().setSetting(`appearance.${key}`, value);
  const reset = (section: "appearance") => void useSettingsStore.getState().resetSection(section);

  return (
    <>
      <Section id="theme" title="Theme" description="System follows your operating system's light or dark preference." onReset={() => void reset("appearance")}>
        <SettingRow title="Color theme" keywords="light dark system mode" control={<ThemeCards value={s.theme} onChange={(v) => set("theme", v)} />} />
        <SettingRow title="Preview background" description="Background of artifact previews in the side panel." keywords="artifact preview" control={
          <div role="radiogroup" aria-label="Preview background" className="inline-flex rounded-button border border-line bg-surface p-0.5">
            {(["light", "dark"] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={s.previewTheme === t} onClick={() => set("previewTheme", t)} className={cn("h-7 rounded-[6px] px-3 text-[13px] capitalize text-ink-muted hover:text-ink", s.previewTheme === t && "bg-surface-subtle text-ink")}>
                {t}
              </button>
            ))}
          </div>
        } />
      </Section>

      <Section id="typography" title="Typography" description="Chat text size and the font used for code.">
        <SettingRow title="Font size" description="Applied to messages and the message box." keywords="text size zoom" control={<Slider label="Font size" value={s.fontSize} min={12} max={18} step={1} format={(v) => `${v}px`} onChange={(v) => set("fontSize", v)} />}>
          <p className="settings-preview mt-2 rounded-[8px] border border-line bg-surface-subtle px-3 py-2 text-ink" style={{ fontSize: `${s.fontSize}px`, lineHeight: 1.6 }} aria-live="off">
            The quick brown fox jumps over the lazy dog. <code className="rounded-[4px] border border-line bg-surface px-1 text-[0.86em]">const answer = 42;</code>
          </p>
        </SettingRow>
        <SettingRow title="Code font" description="JetBrains Mono ships with CodePilot; the others are used when installed on your system." keywords="monospace fira source sf" control={
          <Select ariaLabel="Code font" value={s.codeFont} onChange={(v) => set("codeFont", v)} options={CODE_FONTS.map((f) => ({ value: f.id, label: f.label }))} />
        } />
      </Section>

      <Section id="accent" title="Accent color" description="Used for buttons, links, focus rings and the active skill chips.">
        <SettingRow title="Accent" keywords="colour brand terracotta blue green purple amber rose slate" control={
          <div className="flex flex-wrap items-center gap-2">
            {ACCENT_PRESETS.map((p) => (
              <button key={p.id} type="button" title={p.label} aria-label={p.label} aria-pressed={s.accentColor.toLowerCase() === p.value} onClick={() => set("accentColor", p.value)} className={cn("relative h-7 w-7 rounded-full border border-line transition-transform duration-150 hover:scale-110", s.accentColor.toLowerCase() === p.value && "ring-2 ring-ink/30 ring-offset-2 ring-offset-canvas")} style={{ background: p.value }}>
                {s.accentColor.toLowerCase() === p.value && <Check className="absolute inset-0 m-auto h-3.5 w-3.5 text-white" strokeWidth={2} />}
              </button>
            ))}
            <label className="ml-1 flex items-center gap-2 text-[12.5px] text-ink-muted">
              <span className="sr-only">Custom accent color</span>
              <input type="color" aria-label="Custom accent color" value={s.accentColor} onChange={(e) => set("accentColor", e.target.value)} className="h-7 w-9 cursor-pointer rounded-[6px] border border-line bg-surface p-0.5" />
              <span className="font-mono uppercase">{s.accentColor}</span>
            </label>
          </div>
        } />
      </Section>

      <Section id="layout" title="Layout" description="How much room the navigation and the conversation take.">
        <SettingRow title="Density" description="Compact reduces paddings in settings, messages and panels." control={
          <div role="radiogroup" aria-label="Density" className="inline-flex rounded-button border border-line bg-surface p-0.5">
            {(["comfortable", "compact"] as const).map((d) => (
              <button key={d} type="button" role="radio" aria-checked={s.density === d} onClick={() => set("density", d)} className={cn("h-7 rounded-[6px] px-3 text-[13px] capitalize text-ink-muted hover:text-ink", s.density === d && "bg-surface-subtle text-ink")}>
                {d}
              </button>
            ))}
          </div>
        } />
        <SettingRow title="Sidebar width" control={<Segmented value={String(s.sidebarWidth)} options={["240", "260", "300"]} onChange={(v) => set("sidebarWidth", Number(v))} label="Sidebar width" />} />
        <SettingRow title="Chat max width" description="Maximum width of the conversation column." control={<Segmented value={String(s.chatMaxWidth)} options={["720", "768", "840"]} onChange={(v) => set("chatMaxWidth", Number(v))} label="Chat max width" />} />
      </Section>

      <Section id="chat-display" title="Chat display" description="Small details of the message list.">
        <SettingRow title="Show timestamps" description="Time under each message." control={<Toggle label="Show timestamps" checked={s.showTimestamps} onChange={(v) => set("showTimestamps", v)} />} />
        <SettingRow title="Show token count" description="Input and output tokens per assistant message." control={<Toggle label="Show token count" checked={s.showTokenCount} onChange={(v) => set("showTokenCount", v)} />} />
        <SettingRow title="Reduce motion" description="Disables animations and transitions throughout the interface." keywords="animation" control={<Toggle label="Reduce motion" checked={s.reduceMotion} onChange={(v) => set("reduceMotion", v)} />} />
      </Section>

      <Section id="custom-css" title="Custom CSS" description="Injected on every page as a style element. Use it to tweak the design tokens (--accent, --bg, --text, --border).">
        <SettingRow title="Custom CSS" keywords="advanced style theme override" control={<span className="text-[12.5px] text-ink-muted">{s.customCss.trim() ? `${s.customCss.trim().split("\n").length} line${s.customCss.trim().split("\n").length === 1 ? "" : "s"}` : "None"}</span>}>
          <Textarea value={s.customCss} onChange={(e) => set("customCss", e.target.value)} rows={6} spellCheck={false} aria-label="Custom CSS" placeholder={"/* Example: a slightly warmer canvas */\n:root { --bg: #fbf8f3; }"} className="mt-2 w-full font-mono text-[12.5px]" />
        </SettingRow>
      </Section>
    </>
  );
}

function ThemeCards({ value, onChange }: { value: ThemeChoice; onChange: (v: ThemeChoice) => void }) {
  const cards: { id: ThemeChoice; label: string; Icon: typeof Sun }[] = [
    { id: "light", label: "Light", Icon: Sun },
    { id: "dark", label: "Dark", Icon: Moon },
    { id: "system", label: "System", Icon: Monitor },
  ];
  return (
    <div role="radiogroup" aria-label="Color theme" className="grid grid-cols-3 gap-2">
      {cards.map(({ id, label, Icon }) => {
        const active = value === id;
        return (
          <button key={id} type="button" role="radio" aria-checked={active} onClick={() => onChange(id)} className={cn("group flex flex-col items-start gap-2 rounded-card border p-2 text-left transition-colors duration-150", active ? "border-accent ring-2 ring-accent/20" : "border-line hover:border-ink/20")} aria-label={`${label} theme`}>
            <span className={cn("block h-14 w-full overflow-hidden rounded-[6px] border", id === "dark" ? "border-[#3a3733] bg-[#1f1e1c]" : "border-line bg-[#faf9f7]")} aria-hidden="true">
              <span className="block h-2" style={{ background: "var(--accent)", opacity: 0.85 }} />
              <span className="mx-2 mt-1.5 block h-1.5 w-3/4 rounded-full" style={{ background: id === "dark" ? "#3a3733" : "#e5e2dc" }} />
              <span className="mx-2 mt-1 block h-1.5 w-1/2 rounded-full" style={{ background: id === "dark" ? "#3a3733" : "#e5e2dc" }} />
              <span className="mx-2 mt-2 block h-4 w-2/3 rounded-[4px]" style={{ background: id === "dark" ? "#3a2a22" : "var(--accent-soft)" }} />
            </span>
            <span className="flex items-center gap-1.5 text-[13px] text-ink">
              <Icon className="h-3.5 w-3.5" strokeWidth={1.5} /> {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Segmented({ value, options, onChange, label, format }: { value: string; options: string[]; onChange: (v: string) => void; label: string; format?: (v: string) => string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-button border border-line bg-surface p-0.5">
      {options.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(o)} className={cn("h-7 rounded-[6px] px-3 text-[13px] text-ink-muted hover:text-ink", value === o && "bg-surface-subtle text-ink")}>
          {format ? format(o) : o}
        </button>
      ))}
    </div>
  );
}
