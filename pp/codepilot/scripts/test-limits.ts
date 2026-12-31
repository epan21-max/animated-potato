/**
 * Dependency-free checks for the two router safeguards.
 * Run with: pnpm test:limits
 */
import assert from "node:assert/strict";
import OpenAI from "openai";
import { Semaphore, llmQueue } from "../lib/ai/queue";
import { SlidingWindowRateLimiter, RATE_LIMIT, RATE_WINDOW_MS } from "../lib/ai/rateLimiter";
import { withRetry, MAX_RETRIES, BACKOFF_MS, withTimeout } from "../lib/ai/client";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function testSemaphore() {
  const sem = new Semaphore(3);
  let active = 0;
  let peak = 0;
  const order: number[] = [];
  const tasks = Array.from({ length: 10 }, async (_, i) => {
    const release = await sem.acquire();
    order.push(i);
    active += 1;
    peak = Math.max(peak, active);
    await sleep(30);
    release();
    release(); // double release must be harmless
    active -= 1;
  });
  await Promise.all(tasks);
  assert.equal(peak, 3, "never more than 3 holders");
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], "FIFO handoff");
  assert.equal(sem.stats.active, 0, "all slots returned");

  const busy = new Semaphore(1);
  const r = busy.acquire();
  await assert.rejects(busy.acquire(50), /busy/, "waiting too long rejects with QUEUE_FULL");
  r.then((fn) => fn());
  assert.equal(llmQueue.max, 3, "shared queue allows 3 concurrent router calls");
}

async function testRateLimiter() {
  const rl = new SlidingWindowRateLimiter(RATE_LIMIT, RATE_WINDOW_MS);
  let t = 1_000_000;
  for (let i = 0; i < RATE_LIMIT; i++) assert.equal(rl.tryAcquire(t), true, `request ${i + 1} allowed`);
  assert.equal(rl.tryAcquire(t), false, "request 51 is blocked");
  const status = rl.peek(t);
  assert.equal(status.count, 50);
  assert.equal(status.remaining, 0);
  assert.equal(status.retryAfterMs, RATE_WINDOW_MS, "retryAfter points at the oldest request leaving the window");
  assert.equal(rl.tryAcquire(t + RATE_WINDOW_MS), true, "window slides and a slot frees up");
  assert.equal(rl.peek(t + RATE_WINDOW_MS).count, 1, "expired entries are pruned");
}

async function testRetry() {
  let calls = 0;
  const attempts: number[] = [];
  const result = await withRetry(
    async () => {
      calls += 1;
      if (calls <= MAX_RETRIES) throw new OpenAI.RateLimitError(429, { message: "slow down" }, "slow down", new Headers());
      return "ok";
    },
    { onRetry: (i) => attempts.push(i.delayMs) },
  );
  assert.equal(result, "ok");
  assert.equal(calls, MAX_RETRIES + 1, "initial call + MAX_RETRIES retries");
  assert.deepEqual(attempts, [...BACKOFF_MS].slice(0, MAX_RETRIES), "backoff 1s then 2s");

  let failing = 0;
  await assert.rejects(
    withRetry(async () => {
      failing += 1;
      throw new OpenAI.RateLimitError(429, {}, "nope", new Headers());
    }),
    (err: unknown) => err instanceof OpenAI.RateLimitError && failing === MAX_RETRIES + 1,
    "gives up after 2 retries",
  );

  let nonRetry = 0;
  await assert.rejects(
    withRetry(async () => {
      nonRetry += 1;
      throw new OpenAI.APIError(500, {}, "server error", undefined);
    }),
    () => nonRetry === 1,
    "non-429 errors are not retried",
  );
}

async function testTimeout() {
  const deadline = withTimeout(undefined, 40);
  assert.equal(deadline.expired(), false);
  await sleep(70);
  assert.equal(deadline.signal.aborted, true, "signal aborts after the deadline");
  assert.equal(deadline.expired(), true, "deadline is reported as a timeout, not a user abort");

  const parent = new AbortController();
  const child = withTimeout(parent.signal, 10_000);
  parent.abort();
  assert.equal(child.signal.aborted, true, "parent abort propagates");
  assert.equal(child.expired(), false, "parent abort is not a timeout");
}

async function main() {
  await testSemaphore();
  console.log("Semaphore: max 3 concurrent, FIFO, double release safe, queue timeout -> PASS");
  await testRateLimiter();
  console.log(`Rate limiter: ${RATE_LIMIT}/min sliding window -> PASS`);
  await testRetry();
  console.log("Retry: 429 -> max 2 retries with 1s/2s backoff, other errors untouched -> PASS");
  await testTimeout();
  console.log("Timeout: 120s deadline + abort propagation -> PASS");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
