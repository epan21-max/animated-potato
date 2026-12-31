/** Keyboard shortcuts. Shared by the global handler (AppShell) and the help dialog. */
export interface Shortcut {
  keys: string[];
  label: string;
  group: "Chat" | "Navigation" | "Panels";
  /** Browsers reserve some Cmd/Ctrl combos (Cmd+N, Cmd+T); the handler still listens for them. */
  browserReserved?: boolean;
}

export const SHORTCUTS: Shortcut[] = [
  { keys: ["Mod", "Enter"], label: "Send message", group: "Chat" },
  { keys: ["Shift", "Enter"], label: "New line", group: "Chat" },
  { keys: ["/"], label: "Focus the message box and type a skill", group: "Chat" },
  { keys: ["Esc"], label: "Close menus and dialogs, stop generating", group: "Chat" },
  { keys: ["Mod", "K"], label: "Open the command palette", group: "Navigation" },
  { keys: ["Mod", "N"], label: "New chat", group: "Navigation", browserReserved: true },
  { keys: ["Mod", "B"], label: "Toggle the sidebar", group: "Panels" },
  { keys: ["Mod", "Shift", "A"], label: "Toggle the artifacts panel", group: "Panels" },
  { keys: ["Mod", "Shift", "M"], label: "Toggle the memory panel", group: "Panels" },
  { keys: ["Mod", "/"], label: "Show keyboard shortcuts", group: "Navigation" },
];

export function formatKeys(keys: string[]) {
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform ?? navigator.userAgent);
  return keys.map((k) => (k === "Mod" ? (isMac ? "Cmd" : "Ctrl") : k));
}

export function matchesShortcut(e: { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }, keys: string[]) {
  const mod = keys.includes("Mod");
  const needShift = keys.includes("Shift");
  const needAlt = keys.includes("Alt");
  const main = keys.filter((k) => k !== "Mod" && k !== "Shift" && k !== "Alt")[0];
  const modDown = e.metaKey || e.ctrlKey;
  if (mod !== modDown) return false;
  if (mod && e.metaKey && e.ctrlKey) return false;
  if (needShift !== e.shiftKey) return false;
  if (needAlt !== e.altKey) return false;
  if (!main) return true;
  return e.key.toLowerCase() === main.toLowerCase();
}

export function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}
