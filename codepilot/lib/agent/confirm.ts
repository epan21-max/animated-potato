/**
 * Confirmation registry for dangerous tools. The agent loop registers a
 * pending call and waits; the browser answers through POST /api/agent/confirm
 * (Cancel / Allow once / Always allow). Kept on globalThis so dev-server hot
 * reloads do not orphan pending promises.
 */
export type ConfirmDecision = "allow" | "reject";

export interface PendingConfirmation {
  runId: string;
  callId: string;
  tool: string;
  args: Record<string, unknown>;
  reason?: string;
  createdAt: number;
  settle: (outcome: ConfirmOutcome) => void;
}

export interface ConfirmOutcome {
  decision: ConfirmDecision;
  always: boolean;
  timedOut?: boolean;
}

export const CONFIRM_TIMEOUT_MS = 5 * 60_000;

const globalRef = globalThis as unknown as { __codepilotConfirmations?: Map<string, PendingConfirmation> };
const pending: Map<string, PendingConfirmation> = (globalRef.__codepilotConfirmations ??= new Map());

export function listPendingConfirmations(): Omit<PendingConfirmation, "settle">[] {
  return [...pending.values()].map(({ settle: _settle, ...rest }) => rest);
}

/** Register a pending confirmation and resolve when the user answers, the timeout passes or the run aborts. */
export function waitForConfirmation(info: { runId: string; callId: string; tool: string; args: Record<string, unknown>; reason?: string }, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<ConfirmOutcome> {
  return new Promise((resolve) => {
    const finish = (outcome: ConfirmOutcome) => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      pending.delete(info.callId);
      resolve(outcome);
    };
    const timer = setTimeout(() => finish({ decision: "reject", always: false, timedOut: true }), opts.timeoutMs ?? CONFIRM_TIMEOUT_MS);
    const onAbort = () => finish({ decision: "reject", always: false });
    if (opts.signal?.aborted) return finish({ decision: "reject", always: false });
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    pending.set(info.callId, { ...info, createdAt: Date.now(), settle: finish });
  });
}

/** Answer a pending confirmation. Returns false when the call is unknown or already settled. */
export function resolveConfirmation(callId: string, decision: ConfirmDecision, always = false): PendingConfirmation | null {
  const entry = pending.get(callId);
  if (!entry) return null;
  entry.settle({ decision, always });
  return entry;
}

export function rejectRun(runId: string) {
  for (const entry of [...pending.values()]) if (entry.runId === runId) entry.settle({ decision: "reject", always: false });
}
