/**
 * `run_javascript` sandbox.
 *
 * Layers:
 * 1. The code runs inside a `node:vm` context that receives no host objects at
 *    all (no require/process/Buffer/timers, `codeGeneration.strings` disabled), so
 *    the usual `fn.constructor("return process")()` escape has nothing to grab.
 *    Values leave the context only as strings.
 * 2. The context lives in a worker thread with memory limits; a synchronous
 *    infinite loop is stopped by the vm `timeout`, an asynchronous one by
 *    terminating the worker.
 * 3. The tool is `dangerous` (confirmation) and disabled by default in Settings.
 *
 * Timers are not available inside the sandbox; Promises and `await` are.
 */
import { Worker } from "node:worker_threads";

export interface SandboxResult {
  result: string;
  console: string[];
  error?: string;
  timedOut?: boolean;
  durationMs: number;
}

export const SANDBOX_WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require("node:worker_threads");
const vm = require("node:vm");
const { code, timeoutMs } = workerData;

// Runs INSIDE the context: defines console + the result channel without touching host objects.
const bootstrap = [
  "(function () {",
  "  var logs = [];",
  "  var fmt = function (value) {",
  "    try {",
  "      if (value === undefined) return 'undefined';",
  "      if (typeof value === 'string') return value;",
  "      if (typeof value === 'bigint') return value.toString() + 'n';",
  "      if (typeof value === 'function') return '[Function ' + (value.name || 'anonymous') + ']';",
  "      if (typeof value === 'symbol') return value.toString();",
  "      var seen = new WeakSet();",
  "      var json = JSON.stringify(value, function (k, v) {",
  "        if (typeof v === 'object' && v !== null) { if (seen.has(v)) return '[Circular]'; seen.add(v); }",
  "        if (typeof v === 'bigint') return v.toString() + 'n';",
  "        if (typeof v === 'function') return '[Function]';",
  "        return v;",
  "      }, 2);",
  "      return json === undefined ? String(value) : json;",
  "    } catch (e) { return String(value); }",
  "  };",
  "  var push = function (level, args) {",
  "    if (logs.length >= 200) return;",
  "    logs.push(level + ': ' + Array.prototype.map.call(args, fmt).join(' '));",
  "  };",
  "  globalThis.console = {",
  "    log: function () { push('log', arguments); },",
  "    info: function () { push('info', arguments); },",
  "    warn: function () { push('warn', arguments); },",
  "    error: function () { push('error', arguments); },",
  "    debug: function () { push('debug', arguments); },",
  "  };",
  "  globalThis.__finish = function (value, isError) {",
  "    globalThis.__done = true;",
  "    globalThis.__isError = !!isError;",
  "    try { globalThis.__result = fmt(value); } catch (e) { globalThis.__result = String(value); }",
  "    globalThis.__logs = logs.slice(0, 200);",
  "  };",
  "})();",
].join("\n");

const wrapped = [
  "(function () {",
  "  var run = async function () { " + code + " };",
  "  var outcome;",
  "  try { outcome = run(); } catch (e) { globalThis.__finish(e && (e.stack || e.message) || String(e), true); return; }",
  "  if (outcome && typeof outcome.then === 'function') {",
  "    outcome.then(function (v) { globalThis.__finish(v, false); }, function (e) { globalThis.__finish(e && (e.stack || e.message) || String(e), true); });",
  "  } else { globalThis.__finish(outcome, false); }",
  "})();",
].join("\n");

const context = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } });
let syncError = null;
try {
  vm.runInContext(bootstrap, context, { timeout: timeoutMs });
  vm.runInContext(wrapped, context, { timeout: timeoutMs });
} catch (e) {
  syncError = e;
}

const started = Date.now();
const report = function (payload) {
  parentPort.postMessage(payload);
};
if (syncError) {
  const timedOut = /timed out/i.test(String(syncError.message));
  report({ result: "", logs: [], isError: true, error: timedOut ? "Script execution timed out." : String(syncError.message), timedOut });
} else {
  // Async continuations resolve on the context's microtask queue; poll briefly for completion.
  const poll = function () {
    if (context.__done === true) {
      report({ result: context.__result, logs: context.__logs || [], isError: context.__isError === true });
    } else if (Date.now() - started < timeoutMs) {
      setTimeout(poll, 5);
    } else {
      report({ result: "", logs: [], isError: true, error: "Script execution timed out.", timedOut: true });
    }
  };
  poll();
}
`;

/** Execute `code` in the sandbox. Never throws for user-code failures; only for worker infrastructure errors. */
export function runInSandbox(code: string, opts: { timeoutMs?: number; maxOutputChars?: number } = {}): Promise<SandboxResult> {
  const timeoutMs = Math.min(Math.max(opts.timeoutMs ?? 3000, 500), 15_000);
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const worker = new Worker(SANDBOX_WORKER_SOURCE, {
      eval: true,
      workerData: { code, timeoutMs },
      resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
    });
    let finished = false;
    const finish = (value: SandboxResult) => {
      if (finished) return;
      finished = true;
      clearTimeout(hardStop);
      void worker.terminate();
      resolve(value);
    };
    // Backstop for async loops that keep the microtask queue busy past the vm timeout.
    const hardStop = setTimeout(() => finish({ result: "", console: [], error: `Script execution timed out after ${timeoutMs / 1000}s.`, timedOut: true, durationMs: Date.now() - started }), timeoutMs + 750);
    worker.on("message", (msg: { result: string; logs: string[]; isError: boolean; error?: string; timedOut?: boolean }) => {
      const cap = opts.maxOutputChars ?? 8_000;
      finish({
        result: msg.isError ? "" : msg.result.length > cap ? `${msg.result.slice(0, cap)}\n… [output truncated]` : msg.result,
        console: msg.logs.map((l) => (l.length > 2_000 ? `${l.slice(0, 2_000)}…` : l)),
        error: msg.isError ? msg.error ?? msg.result ?? "Script failed." : undefined,
        timedOut: msg.timedOut,
        durationMs: Date.now() - started,
      });
    });
    worker.on("error", (err: Error & { code?: string }) => finish({ result: "", console: [], error: err.code === "ERR_WORKER_OUT_OF_MEMORY" ? "The script exceeded the memory limit (64MB)." : `Sandbox error: ${err.message}`, durationMs: Date.now() - started }));
    worker.on("exit", (code) => {
      if (!finished) finish({ result: "", console: [], error: `The sandbox stopped unexpectedly (exit ${code}).`, durationMs: Date.now() - started });
    });
  });
}
