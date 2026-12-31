/** Opt-in diagnostics: `CODEPILOT_DEBUG=1` prints request count, queue depth and active slots. */
export const DEBUG = process.env.CODEPILOT_DEBUG === "1";

export function debugLog(scope: "rate-limit" | "queue" | "router" | "classifier" | "chat", message: string, data?: Record<string, unknown>) {
  if (!DEBUG) return;
  const suffix = data ? " " + JSON.stringify(data) : "";
  console.log(`[codepilot:${scope}] ${message}${suffix}`);
}
