import { AppError } from "@/lib/errors";

export const MAX_CONCURRENT = 3;
/** How long a request may wait for a slot before we give up (spec: "queue penuh > 30 detik"). */
export const QUEUE_TIMEOUT_MS = 30_000;

interface Waiter {
  resolve: (release: () => void) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * Counting semaphore. At most `max` holders at once; everyone else queues FIFO.
 * The returned release function is idempotent, so a double release can never
 * free a slot that belongs to somebody else.
 */
export class Semaphore {
  private active = 0;
  private waiters: Waiter[] = [];

  constructor(readonly max: number) {}

  get stats() {
    return { active: this.active, pending: this.waiters.length, max: this.max };
  }

  acquire(timeoutMs?: number): Promise<() => void> {
    if (this.active < this.max) return Promise.resolve(this.enter());
    return new Promise((resolve, reject) => {
      const waiter: Waiter = { resolve, timer: null };
      if (timeoutMs) {
        waiter.timer = setTimeout(() => {
          this.waiters = this.waiters.filter((w) => w !== waiter);
          reject(new AppError("QUEUE_FULL", "Server is busy, please try again in a moment."));
        }, timeoutMs);
      }
      this.waiters.push(waiter);
    });
  }

  private enter(): () => void {
    this.active += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active -= 1;
      const next = this.waiters.shift();
      if (next) {
        if (next.timer) clearTimeout(next.timer);
        next.resolve(this.enter());
      }
    };
  }
}

/** Kept on globalThis so dev-server hot reloads share one queue instead of resetting it. */
const globalRef = globalThis as unknown as { __codepilotQueue?: Semaphore };
export const llmQueue: Semaphore = (globalRef.__codepilotQueue ??= new Semaphore(MAX_CONCURRENT));

/** Run `fn` while holding a queue slot. Rejects with QUEUE_FULL if the wait exceeds `queueTimeoutMs`. */
export async function withSlot<T>(fn: () => Promise<T>, queueTimeoutMs = QUEUE_TIMEOUT_MS): Promise<T> {
  const release = await llmQueue.acquire(queueTimeoutMs);
  try {
    return await fn();
  } finally {
    release();
  }
}

export function getQueueStats() {
  return llmQueue.stats;
}
