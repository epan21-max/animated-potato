import OpenAI from "openai";
import { AppError } from "@/lib/errors";
import { sleep } from "@/lib/utils";
import { debugLog } from "./debug";
import { CLASSIFIER_MODEL, isAvailableModel } from "./models";

/** Router limits we defend against. */
export const REQUEST_TIMEOUT_MS = 120_000;
export const MAX_RETRIES = 2;
/** Exponential backoff applied to 429 responses: 1s, 2s, 4s (only the first MAX_RETRIES are used). */
export const BACKOFF_MS = [1000, 2000, 4000] as const;

export function getLlmEnv() {
  const apiKey = process.env.IKEM_API_KEY;
  const baseUrl = process.env.IKEM_BASE_URL || "https://api.ikemm.xyz/v1";
  return { apiKey, baseUrl, configured: Boolean(apiKey) };
}

let cached: OpenAI | null = null;

/** OpenAI-compatible client pointed at the ikemm router. Retries are handled by `withRetry` so the SDK's own loop is off. */
export function getLlmClient(): OpenAI {
  if (cached) return cached;
  const { apiKey, baseUrl, configured } = getLlmEnv();
  if (!configured) {
    throw new AppError("CONFIG", "IKEM_API_KEY is not set. Add it to .env.local and restart the server.");
  }
  cached = new OpenAI({
    apiKey,
    baseURL: baseUrl,
    maxRetries: 0,
    timeout: REQUEST_TIMEOUT_MS,
    // Keep the connection alive between SSE chunks.
    fetch: (url, init) => fetch(url, { ...init, keepalive: false }),
  });
  return cached;
}

export function isRateLimitError(err: unknown): boolean {
  if (err instanceof OpenAI.RateLimitError) return true;
  return err instanceof OpenAI.APIError && err.status === 429;
}

export function retryAfterSeconds(err: unknown): number | undefined {
  if (!(err instanceof OpenAI.APIError)) return undefined;
  const header = err.headers?.["retry-after"];
  if (header) {
    const n = Number(Array.isArray(header) ? header[0] : header);
    if (Number.isFinite(n)) return n;
  }
  const body = (err.error as { retry_after?: unknown; retryAfter?: unknown } | undefined) ?? {};
  const candidate = body.retry_after ?? body.retryAfter;
  if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
  return undefined;
}

export interface RetryHooks {
  onRetry?: (info: { attempt: number; delayMs: number; retryAfter?: number }) => void;
  signal?: AbortSignal;
}

/**
 * Run `fn`, retrying at most MAX_RETRIES times when the router answers 429.
 * Only failures before any stream chunk was received can be retried safely.
 */
export async function withRetry<T>(fn: () => Promise<T>, hooks: RetryHooks = {}): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (!isRateLimitError(err) || attempt >= MAX_RETRIES) throw err;
      const retryAfter = retryAfterSeconds(err);
      const delayMs = Math.max(BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)], retryAfter ? retryAfter * 1000 : 0);
      attempt += 1;
      debugLog("router", "429 from router, backing off", { attempt, delayMs });
      hooks.onRetry?.({ attempt, delayMs, retryAfter });
      await sleep(delayMs, hooks.signal);
    }
  }
}

/** Combine the request abort signal with the 120s per-request timeout. `expired()` tells the two apart afterwards. */
export function withTimeout(signal: AbortSignal | undefined, ms = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    controller.abort(new DOMException("Request timed out", "TimeoutError"));
  }, ms);
  const onAbort = () => controller.abort(signal?.reason);
  if (signal?.aborted) controller.abort(signal.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  controller.signal.addEventListener("abort", () => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  });
  return { signal: controller.signal, expired: () => expired };
}

export function isTimeoutError(err: unknown): boolean {
  if (err instanceof OpenAI.APIConnectionTimeoutError) return true;
  if (err instanceof DOMException && (err.name === "TimeoutError" || err.code === 23)) return true;
  return err instanceof Error && err.name === "TimeoutError";
}

export function isAbortError(err: unknown): boolean {
  if (err instanceof OpenAI.APIUserAbortError) return true;
  return err instanceof Error && err.name === "AbortError";
}

/** Translate SDK errors into the typed codes the client understands. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (isAbortError(err)) return new AppError("INTERNAL", "Request cancelled.", { status: 499, cause: err });
  if (isTimeoutError(err)) {
    return new AppError("TIMEOUT", `The router did not answer within ${REQUEST_TIMEOUT_MS / 1000}s.`, { cause: err });
  }
  if (err instanceof OpenAI.APIError) {
    const message = err.message || "Router error";
    if (err.status === 401 || err.status === 403) {
      return new AppError("CONFIG", "The router rejected the API key (401). Check IKEM_API_KEY in .env.local.", { cause: err });
    }
    if (err.status === 404) {
      return new AppError("UPSTREAM_ERROR", "The router does not know this model (404).", { cause: err });
    }
    if (err.status === 429) {
      const ra = retryAfterSeconds(err);
      return new AppError("RATE_LIMIT", "The router rate limit was hit.", { details: ra ? { retryAfter: ra } : undefined, cause: err });
    }
    if (err.status === 502 || err.status === 503 || err.status === 504) {
      return new AppError("UPSTREAM_ERROR", `The router is unavailable (${err.status}). Please try again shortly.`, { cause: err });
    }
    return new AppError("UPSTREAM_ERROR", message, { cause: err });
  }
  if (err instanceof OpenAI.APIConnectionError) {
    return new AppError("UPSTREAM_ERROR", "Could not reach the router. Check your network or IKEM_BASE_URL.", { cause: err });
  }
  return new AppError("UPSTREAM_ERROR", err instanceof Error ? err.message : "Unexpected router error.", { cause: err });
}

/** Small helper for non-streaming JSON calls (classifier, connection test). */
export async function completeJson<T>(args: { model: string; messages: OpenAI.ChatCompletionMessageParam[]; signal?: AbortSignal }): Promise<T> {
  const model = isAvailableModel(args.model) ? args.model : CLASSIFIER_MODEL;
  // NOTE: `temperature` is deliberately omitted. The ikemm router answers 400 for
  // ryna/mistral-5-nano when a temperature is sent alongside response_format.
  const res = await getLlmClient().chat.completions.create(
    {
      model,
      messages: args.messages,
      response_format: { type: "json_object" },
      stream: false,
    },
    { signal: args.signal, timeout: REQUEST_TIMEOUT_MS },
  );
  const text = res.choices[0]?.message?.content ?? "";
  return JSON.parse(stripJsonFence(text)) as T;
}

export function stripJsonFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1] : trimmed;
}
