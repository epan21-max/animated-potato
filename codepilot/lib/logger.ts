/**
 * Server logger whose level follows Settings → Privacy → Log level
 * (error | warn | info | debug). `CODEPILOT_DEBUG=1` forces debug.
 */
import { getLogLevel, type LogLevel } from "@/lib/log-level";

const ORDER: Record<LogLevel, number> = { error: 0, warn: 1, info: 2, debug: 3 };

export function resolveLogLevel(): LogLevel {
  return process.env.CODEPILOT_DEBUG === "1" ? "debug" : getLogLevel();
}

export function log(level: LogLevel, scope: string, message: string, data?: Record<string, unknown>) {
  if (ORDER[level] > ORDER[resolveLogLevel()]) return;
  const line = `[codepilot:${scope}] ${message}${data ? " " + JSON.stringify(data) : ""}`;
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  error: (scope: string, message: string, data?: Record<string, unknown>) => log("error", scope, message, data),
  warn: (scope: string, message: string, data?: Record<string, unknown>) => log("warn", scope, message, data),
  info: (scope: string, message: string, data?: Record<string, unknown>) => log("info", scope, message, data),
  debug: (scope: string, message: string, data?: Record<string, unknown>) => log("debug", scope, message, data),
};
