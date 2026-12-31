/** Diagnostics. `CODEPILOT_DEBUG=1` always enables them; otherwise they follow Settings → Privacy → Log level (debug). */
import { getLogLevel } from "@/lib/log-level";

export const DEBUG = process.env.CODEPILOT_DEBUG === "1";

export function debugLog(scope: "rate-limit" | "queue" | "router" | "classifier" | "chat" | "agent" | "retention", message: string, data?: Record<string, unknown>) {
  if (!DEBUG && getLogLevel() !== "debug") return;
  const suffix = data ? " " + JSON.stringify(data) : "";
  console.log(`[codepilot:${scope}] ${message}${suffix}`);
}
