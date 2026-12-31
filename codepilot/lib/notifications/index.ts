"use client";

/**
 * Notifications: in-app toasts (sonner), a WebAudio chime and desktop
 * notifications (Notification API), gated by Settings → Notifications and the
 * do-not-disturb window. Call `notify({ kind, title, body })` from anywhere.
 */
import { toast } from "sonner";
import { useSettingsStore } from "@/lib/settings/store";

export type NotificationKind = "agent.done" | "agent.error" | "response.done" | "rateLimit" | "error" | "generic";

export interface NotificationInput {
  kind: NotificationKind;
  title: string;
  body?: string;
  /** sonner action, e.g. { label: "Open", onClick } */
  action?: { label: string; onClick: () => void };
}

const KIND_SETTING: Record<NotificationKind, keyof (ReturnType<typeof getNotificationSettings>) | null> = {
  "agent.done": "agentCompletion",
  "agent.error": "errors",
  "response.done": "longResponse",
  rateLimit: "rateLimitWarning",
  error: "errors",
  generic: null,
};

function getNotificationSettings() {
  return useSettingsStore.getState().settings.notifications;
}

export function isDndActive(n = getNotificationSettings(), now = new Date()): boolean {
  if (!n.doNotDisturb) return false;
  const minutes = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = n.dndStart.split(":").map(Number);
  const [eh, em] = n.dndEnd.split(":").map(Number);
  const start = (sh || 0) * 60 + (sm || 0);
  const end = (eh || 0) * 60 + (em || 0);
  return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

let audioContext: AudioContext | null = null;

/** Short two-tone chime synthesised on the fly (no asset to ship). */
export function playChime(volume = 0.6) {
  if (typeof window === "undefined") return;
  try {
    audioContext ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (audioContext.state === "suspended") void audioContext.resume();
    const ctx = audioContext;
    const now = ctx.currentTime;
    const tone = (frequency: number, at: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0, now + at);
      gain.gain.linearRampToValueAtTime(volume * 0.25, now + at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + duration);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + at);
      osc.stop(now + at + duration + 0.02);
    };
    tone(880, 0, 0.18);
    tone(1320, 0.12, 0.22);
  } catch {
    /* audio unavailable */
  }
}

export function desktopPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function requestDesktopPermission(): Promise<NotificationPermission | "unsupported"> {
  const current = desktopPermission();
  if (current === "unsupported") return current;
  if (current === "default") {
    try {
      return await Notification.requestPermission();
    } catch {
      return Notification.permission;
    }
  }
  return current;
}

export function notify(input: NotificationInput) {
  if (typeof window === "undefined") return;
  const n = getNotificationSettings();
  const dnd = isDndActive(n);
  const gate = KIND_SETTING[input.kind];
  if (gate && n[gate] === false) return;

  if (n.toast && !dnd) {
    const fn = input.kind === "error" || input.kind === "agent.error" ? toast.error : input.kind === "rateLimit" ? toast.warning : input.kind === "generic" ? toast.message : toast.success;
    fn(input.title, { description: input.body, action: input.action, id: input.kind === "rateLimit" ? "rate-limit" : undefined });
  }
  if (n.sound && !dnd) playChime(n.volume);
  if (n.desktop && !dnd && desktopPermission() === "granted") {
    try {
      const note = new Notification(input.title, { body: input.body ?? "", icon: "/favicon.ico" });
      note.onclick = () => {
        window.focus();
        note.close();
        input.action?.onClick();
      };
    } catch {
      /* desktop notifications unavailable */
    }
  }
}
