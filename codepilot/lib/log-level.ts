/** In-memory log level shared by the server logger and the diagnostics in lib/ai/debug.ts. Dependency-free. */
export type LogLevel = "error" | "warn" | "info" | "debug";
let current: LogLevel = "warn";
export function getLogLevel(): LogLevel {
  return current;
}
export function setLogLevel(level: LogLevel) {
  current = level;
}
