"use client";

import { useEffect, useState } from "react";
import { BellOff, Volume2 } from "lucide-react";
import { Section } from "@/components/settings/Section";
import { SettingRow } from "@/components/settings/SettingRow";
import { Slider } from "@/components/settings/Slider";
import { Toggle } from "@/components/settings/Toggle";
import { Button } from "@/components/ui/button";
import { useSettingsStore } from "@/lib/settings/store";
import { desktopPermission, isDndActive, notify, playChime, requestDesktopPermission } from "@/lib/notifications";

export function NotificationsSettings() {
  const n = useSettingsStore((st) => st.settings.notifications);
  const set = (key: keyof typeof n, value: unknown) => useSettingsStore.getState().setSetting(`notifications.${key}`, value);
  const reset = (section: "notifications") => void useSettingsStore.getState().resetSection(section);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [dndNow, setDndNow] = useState(false);

  useEffect(() => {
    setPermission(desktopPermission());
    const tick = () => setDndNow(isDndActive());
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [n.doNotDisturb, n.dndStart, n.dndEnd]);

  const enableDesktop = async (on: boolean) => {
    if (on) {
      const result = await requestDesktopPermission();
      setPermission(result);
      set("desktop", result === "granted");
      if (result !== "granted") notify({ kind: "generic", title: "Desktop notifications blocked", body: result === "unsupported" ? "This browser does not support them." : "Allow them in the browser's site settings and try again." });
    } else set("desktop", false);
  };

  return (
    <>
      <Section id="in-app" title="In-app" description="Toasts appear in the corner of the window; sound plays through the browser's audio output." onReset={() => void reset("notifications")}>
        <SettingRow title="Show toasts" control={<Toggle label="Show toasts" checked={n.toast} onChange={(v) => set("toast", v)} />} />
        <SettingRow title="Toast position" control={
          <div role="radiogroup" aria-label="Toast position" className="inline-flex rounded-button border border-line bg-surface p-0.5">
            {(["top-right", "top-center", "bottom-right"] as const).map((p) => (
              <button key={p} type="button" role="radio" aria-checked={n.position === p} onClick={() => set("position", p)} className={`h-7 rounded-[6px] px-3 text-[13px] capitalize text-ink-muted hover:text-ink ${n.position === p ? "bg-surface-subtle text-ink" : ""}`}>
                {p.replace("-", " ")}
              </button>
            ))}
          </div>
        } />
        <SettingRow title="Play a sound" control={<Toggle label="Play a sound" checked={n.sound} onChange={(v) => set("sound", v)} />} />
        <SettingRow title="Volume" control={
          <span className="flex items-center gap-2">
            <Slider label="Volume" value={Math.round(n.volume * 100)} min={0} max={100} step={5} format={(v) => `${v}%`} disabled={!n.sound} onChange={(v) => set("volume", v / 100)} />
            <Button variant="secondary" size="sm" disabled={!n.sound} onClick={() => playChime(n.volume)} aria-label="Test sound">
              <Volume2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Test
            </Button>
          </span>
        } />
      </Section>

      <Section id="desktop" title="Desktop" description="System notifications when the window is in the background. The browser asks for permission the first time you enable them.">
        <SettingRow title="Desktop notifications" description={permission === "unsupported" ? "Not supported by this browser." : permission === "denied" ? "Blocked by the browser. Reset the permission for this site to use them." : undefined} control={<Toggle label="Desktop notifications" checked={n.desktop} disabled={permission === "unsupported" || permission === "denied"} onChange={(v) => void enableDesktop(v)} />} />
        <SettingRow title="Preview" description="Send a test notification through every enabled channel." control={<Button variant="secondary" size="sm" onClick={() => notify({ kind: "generic", title: "Test notification", body: "Toasts, sound and desktop alerts use these settings." })}>Send test</Button>} />
      </Section>

      <Section id="events" title="Events" description="Which happenings produce a toast, sound or desktop notification.">
        <SettingRow title="Agent finished" description="A run completes or stops at the step limit." control={<Toggle label="Agent finished" checked={n.agentCompletion} onChange={(v) => set("agentCompletion", v)} />} />
        <SettingRow title="Errors" description="Failed replies and agent runs." control={<Toggle label="Errors" checked={n.errors} onChange={(v) => set("errors", v)} />} />
        <SettingRow title="Rate limit warnings" description="The router's 50 requests per minute are used up." control={<Toggle label="Rate limit warnings" checked={n.rateLimitWarning} onChange={(v) => set("rateLimitWarning", v)} />} />
        <SettingRow title="Long responses" description="A reply that took more than 20 seconds is complete." control={<Toggle label="Long responses" checked={n.longResponse} onChange={(v) => set("longResponse", v)} />} />
      </Section>

      <Section id="dnd" title="Do not disturb" description="Silences every channel during the scheduled window.">
        <SettingRow title="Enable schedule" keywords="quiet hours dnd" control={<Toggle label="Do not disturb" checked={n.doNotDisturb} onChange={(v) => set("doNotDisturb", v)} />} />
        <SettingRow title="Window" description={dndNow ? "Active right now." : "Times are in your local time zone; a window may cross midnight."} control={
          <span className="flex items-center gap-2">
            <input type="time" aria-label="Do not disturb start" value={n.dndStart} disabled={!n.doNotDisturb} onChange={(e) => set("dndStart", e.target.value || "22:00")} className="h-9 rounded-button border border-line bg-surface px-2 text-[13.5px] text-ink disabled:opacity-50" />
            <span className="text-ink-muted">to</span>
            <input type="time" aria-label="Do not disturb end" value={n.dndEnd} disabled={!n.doNotDisturb} onChange={(e) => set("dndEnd", e.target.value || "08:00")} className="h-9 rounded-button border border-line bg-surface px-2 text-[13.5px] text-ink disabled:opacity-50" />
            {dndNow && (
              <span className="inline-flex items-center gap-1 rounded-[6px] border border-warning/30 bg-warning/10 px-1.5 py-px text-[11.5px] text-warning">
                <BellOff className="h-3 w-3" strokeWidth={1.5} /> On
              </span>
            )}
          </span>
        } />
      </Section>
    </>
  );
}
